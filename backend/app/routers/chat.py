import json
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.chat import build_upstream_body, get_http_client
from app.config import get_settings
from app.db import get_db, get_db_factory
from app.deps import get_current_user
from app.models import Conversation, Message, User

router = APIRouter(prefix="/api/chat", tags=["chat"])


class ChatStreamIn(BaseModel):
    conversation_id: int
    content: str = Field(min_length=1, max_length=5000)
    model: Literal["deepseek-flash", "deepseek-v4-pro"]
    thinking: bool = True
    web_search: bool = False


def _sse(payload: dict) -> str:
    return "data: " + json.dumps(payload, ensure_ascii=False) + "\n\n"


@router.post("/stream")
def chat_stream(
    payload: ChatStreamIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
    client: httpx.AsyncClient = Depends(get_http_client),
    db_factory=Depends(get_db_factory),
):
    conv = db.scalar(
        select(Conversation).where(
            Conversation.id == payload.conversation_id,
            Conversation.user_id == user.id,
        )
    )
    if conv is None:
        raise HTTPException(status_code=404, detail="会话不存在")

    if payload.web_search and payload.model != "deepseek-flash":
        raise HTTPException(
            status_code=400,
            detail="DeepSeek-V4-Pro 不支持联网搜索，请切换到 Flash 模型",
        )

    history = db.scalars(
        select(Message)
        .where(Message.conversation_id == conv.id)
        .order_by(Message.created_at.asc(), Message.id.asc())
    ).all()

    user_msg = Message(conversation_id=conv.id, role="user", content=payload.content)
    db.add(user_msg)
    if not conv.title:
        conv.title = payload.content[:20]
    db.commit()

    # Snapshot everything the generator needs: the request-scoped session
    # is closed as soon as the StreamingResponse starts.
    conv_id = conv.id
    body = build_upstream_body(
        history, payload.content, payload.model, payload.thinking, payload.web_search
    )
    model = payload.model
    content_text = payload.content
    thinking = payload.thinking
    web_search = payload.web_search
    settings = get_settings()

    def persist_assistant(out_db: Session, content: str, reasoning: str, citations: list) -> Message:
        asst = Message(
            conversation_id=conv_id,
            role="assistant",
            content=content,
            reasoning_content=reasoning or None,
            citations=citations or None,
            model=model,
            thinking=thinking,
            web_search=web_search,
        )
        out_db.add(asst)
        conv_row = out_db.get(Conversation, conv_id)
        if conv_row is not None and not conv_row.title:
            conv_row.title = content_text[:20]
        out_db.commit()
        out_db.refresh(asst)
        return asst

    async def event_source():
        content = ""
        reasoning = ""
        citations: list[dict] = []
        out_db = db_factory()
        try:
            async with client.stream(
                "POST",
                "/chat/completions",
                json=body,
                headers={"Authorization": f"Bearer {settings.deepseek_api_key}"},
            ) as upstream:
                if upstream.status_code != 200:
                    detail = (await upstream.aread()).decode("utf-8", errors="ignore")[:200]
                    persist_assistant(out_db, content, reasoning, citations)
                    yield _sse(
                        {"type": "error", "message": f"上游服务异常（{upstream.status_code}）：{detail}"}
                    )
                else:
                    async for line in upstream.aiter_lines():
                        if not line.startswith("data: "):
                            continue
                        raw = line[len("data: "):]
                        if raw == "[DONE]":
                            break
                        try:
                            chunk = json.loads(raw)
                        except json.JSONDecodeError:
                            continue
                        for choice in chunk.get("choices") or []:
                            delta = choice.get("delta") or {}
                            content += delta.get("content") or ""
                            reasoning += delta.get("reasoning_content") or ""
                            for ann in delta.get("annotations") or []:
                                cite = ann.get("url_citation") or ann
                                if cite.get("url") and all(c["url"] != cite["url"] for c in citations):
                                    citations.append({"url": cite["url"], "title": cite.get("title")})
                        yield line + "\n\n"

                    asst = persist_assistant(out_db, content, reasoning, citations)
                    yield _sse({"type": "done", "message_id": asst.id, "citations": citations})
        except httpx.HTTPError as exc:
            persist_assistant(out_db, content, reasoning, citations)
            yield _sse({"type": "error", "message": f"连接上游失败：{exc.__class__.__name__}"})
        finally:
            out_db.close()

    return StreamingResponse(
        event_source(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
