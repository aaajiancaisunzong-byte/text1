import json

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

UPSTREAM = "\n".join(
    [
        'data: {"choices":[{"delta":{"reasoning_content":"先想"}}]}',
        'data: {"choices":[{"delta":{"content":"你好"}}]}',
        'data: {"choices":[{"delta":{"content":"，世界"}}]}',
        'data: {"choices":[{"delta":{"content":""},"finish_reason":"stop"}]}',
        "data: [DONE]",
        "",
        "",
    ]
)

CITED_UPSTREAM = "\n".join(
    [
        'data: {"choices":[{"delta":{"content":"今天多云"}}]}',
        'data: {"choices":[{"delta":{"annotations":[{"type":"url_citation","url_citation":{"url":"https://a","title":"A"}}]}}]}',
        "data: [DONE]",
        "",
    ]
)


@pytest.fixture()
def client(engine, session):
    from app.main import app
    from app.db import get_db

    factory = sessionmaker(bind=engine)

    def override_get_db():
        db = factory()
        try:
            yield db
        finally:
            db.close()

    from app.db import get_db_factory

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_db_factory] = lambda: factory
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def make_user(client, name="alice"):
    r = client.post("/api/auth/register", json={"username": name, "password": "secret123"})
    return {"Authorization": f"Bearer {r.json()['token']}"}


def build_client(factory, handler, seen: list):
    def recording_handler(request):
        seen.append(request)
        return handler(request)

    return httpx.AsyncClient(
        transport=httpx.MockTransport(recording_handler), base_url="http://upstream"
    )


def parse_events(text: str) -> list[dict]:
    events = []
    for line in text.splitlines():
        if not line.startswith("data: "):
            continue
        raw = line[len("data: "):]
        if raw == "[DONE]":
            continue
        events.append(json.loads(raw))
    return events


def stream(client, headers, payload, handler=None, seen=None):
    from app.chat import get_http_client

    handler = handler or (
        lambda req: httpx.Response(
            200, content=UPSTREAM, headers={"content-type": "text/event-stream"}
        )
    )
    factory = build_client(None, handler, seen if seen is not None else [])
    from app.main import app

    app.dependency_overrides[get_http_client] = lambda: factory
    with client.stream("POST", "/api/chat/stream", headers=headers, json=payload) as r:
        assert r.status_code == 200
        return r.read().decode("utf-8")


def seed_conversation(client, headers) -> int:
    return client.post("/api/conversations", headers=headers).json()["id"]


def test_stream_passthrough_and_persist(client, engine):
    from app.models import Conversation, Message
    from sqlalchemy.orm import sessionmaker

    headers = make_user(client)
    cid = seed_conversation(client, headers)
    body = stream(
        client,
        headers,
        {"conversation_id": cid, "content": "给我安排三天昆明行程", "model": "deepseek-flash",
         "thinking": True, "web_search": False},
    )
    events = parse_events(body)
    assert events[1]["choices"][0]["delta"]["content"] == "你好"
    done = events[-1]
    assert done["type"] == "done"

    db = sessionmaker(bind=engine)()
    msgs = db.query(Message).filter_by(conversation_id=cid).order_by(Message.id).all()
    assert [m.role for m in msgs] == ["user", "assistant"]
    assert msgs[0].content == "给我安排三天昆明行程"
    assert msgs[1].content == "你好，世界"
    assert msgs[1].reasoning_content == "先想"
    assert msgs[1].model == "deepseek-flash"
    conv = db.get(Conversation, cid)
    assert conv.title == "给我安排三天昆明行程"[:20]
    db.close()


def test_stream_citations(client, engine):
    from app.models import Message
    from sqlalchemy.orm import sessionmaker

    headers = make_user(client)
    cid = seed_conversation(client, headers)
    body = stream(
        client,
        headers,
        {"conversation_id": cid, "content": "天气", "model": "deepseek-flash",
         "thinking": True, "web_search": True},
        handler=lambda req: httpx.Response(200, content=CITED_UPSTREAM),
    )
    done = parse_events(body)[-1]
    assert done["citations"] == [{"url": "https://a", "title": "A"}]

    db = sessionmaker(bind=engine)()
    asst = db.query(Message).filter_by(conversation_id=cid, role="assistant").one()
    assert asst.citations[0]["url"] == "https://a"
    db.close()


def test_stream_thinking_disabled_and_tools(client):
    headers = make_user(client)
    cid = seed_conversation(client, headers)
    seen = []
    stream(
        client,
        headers,
        {"conversation_id": cid, "content": "hi", "model": "deepseek-flash",
         "thinking": False, "web_search": True},
        seen=seen,
    )
    sent = json.loads(seen[0].content)
    assert sent["thinking"] == {"type": "disabled"}
    assert {t["type"] for t in sent["tools"]} == {"deepseek_web_search", "deepseek_read_url"}


def test_stream_upstream_error(client, engine):
    from app.models import Message
    from sqlalchemy.orm import sessionmaker

    headers = make_user(client)
    cid = seed_conversation(client, headers)
    body = stream(
        client,
        headers,
        {"conversation_id": cid, "content": "hi", "model": "deepseek-flash",
         "thinking": True, "web_search": False},
        handler=lambda req: httpx.Response(500, json={"error": "boom"}),
    )
    last = parse_events(body)[-1]
    assert last["type"] == "error"
    assert last["message"]

    db = sessionmaker(bind=engine)()
    asst = db.query(Message).filter_by(conversation_id=cid, role="assistant").one()
    assert asst.content == ""
    db.close()


def test_chat_validation(client):
    headers = make_user(client)
    cid = seed_conversation(client, headers)
    for payload in [
        {"conversation_id": cid, "content": "", "model": "deepseek-flash"},
        {"conversation_id": cid, "content": "x" * 5001, "model": "deepseek-flash"},
        {"conversation_id": cid, "content": "hi", "model": "deepseek-v5"},
    ]:
        r = client.post("/api/chat/stream", headers=headers, json=payload)
        assert r.status_code == 422, payload

    other = {"Authorization": f"Bearer {client.post('/api/auth/register', json={'username': 'bob2', 'password': 'secret123'}).json()['token']}"}
    r = client.post(
        "/api/chat/stream",
        headers=other,
        json={"conversation_id": cid, "content": "hi", "model": "deepseek-flash"},
    )
    assert r.status_code == 404
    assert r.json() == {"detail": "会话不存在"}


def test_v4_pro_rejects_web_search(client):
    headers = make_user(client, "carol01")
    cid = seed_conversation(client, headers)
    r = client.post(
        "/api/chat/stream",
        headers=headers,
        json={"conversation_id": cid, "content": "天气", "model": "deepseek-v4-pro",
              "thinking": False, "web_search": True},
    )
    assert r.status_code == 400
    assert r.json() == {"detail": "DeepSeek-V4-Pro 不支持联网搜索，请切换到 Flash 模型"}
