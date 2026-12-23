import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker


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

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def make_user(client, name="alice"):
    r = client.post("/api/auth/register", json={"username": name, "password": "secret123"})
    token = r.json()["token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def alice(client):
    return make_user(client, "alice")


@pytest.fixture()
def bob(client):
    return make_user(client, "bob")


def test_create_and_list(client, alice):
    r1 = client.post("/api/conversations", headers=alice)
    assert r1.status_code == 201
    assert r1.json()["title"] == ""
    assert client.post("/api/conversations", headers=alice).status_code == 201
    r = client.get("/api/conversations", headers=alice)
    assert r.status_code == 200
    assert len(r.json()) == 2


def test_rename(client, alice):
    cid = client.post("/api/conversations", headers=alice).json()["id"]
    r = client.patch(f"/api/conversations/{cid}", json={"title": "新标题"}, headers=alice)
    assert r.status_code == 200
    assert r.json()["title"] == "新标题"

    r = client.patch(f"/api/conversations/{cid}", json={"title": ""}, headers=alice)
    assert r.status_code == 422


def test_delete_cascades(client, alice):
    cid = client.post("/api/conversations", headers=alice).json()["id"]
    r = client.delete(f"/api/conversations/{cid}", headers=alice)
    assert r.status_code == 204
    assert client.get("/api/conversations", headers=alice).json() == []
    assert client.get(f"/api/conversations/{cid}/messages", headers=alice).status_code == 404


def test_conversation_isolation(client, alice, bob):
    cid = client.post("/api/conversations", headers=alice).json()["id"]
    for method, url, kwargs in [
        ("get", f"/api/conversations/{cid}/messages", {}),
        ("patch", f"/api/conversations/{cid}", {"json": {"title": "x"}}),
        ("delete", f"/api/conversations/{cid}", {}),
    ]:
        r = getattr(client, method)(url, headers=bob, **kwargs)
        assert r.status_code == 404, (method, r.json())
        assert r.json() == {"detail": "会话不存在"}


def test_list_requires_auth(client):
    assert client.get("/api/conversations").status_code == 401
