from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import Conversation, Message, User
from app.schemas import ConversationOut, ConversationRenameIn, MessageOut

router = APIRouter(prefix="/api/conversations", tags=["conversations"])


def _owned_conversation(db: Session, cid: int, user: User) -> Conversation:
    conv = db.scalar(
        select(Conversation).where(
            Conversation.id == cid, Conversation.user_id == user.id
        )
    )
    if conv is None:
        raise HTTPException(status_code=404, detail="会话不存在")
    return conv


@router.get("", response_model=list[ConversationOut])
def list_conversations(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    convs = db.scalars(
        select(Conversation)
        .where(Conversation.user_id == user.id)
        .order_by(Conversation.updated_at.desc())
    ).all()
    return [ConversationOut.model_validate(c) for c in convs]


@router.post("", response_model=ConversationOut, status_code=201)
def create_conversation(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    conv = Conversation(user_id=user.id, title="")
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return ConversationOut.model_validate(conv)


@router.patch("/{cid}", response_model=ConversationOut)
def rename_conversation(
    cid: int,
    payload: ConversationRenameIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    conv = _owned_conversation(db, cid, user)
    conv.title = payload.title
    db.commit()
    db.refresh(conv)
    return ConversationOut.model_validate(conv)


@router.delete("/{cid}", status_code=204)
def delete_conversation(
    cid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    conv = _owned_conversation(db, cid, user)
    db.query(Message).filter(Message.conversation_id == conv.id).delete()
    db.delete(conv)
    db.commit()
    return None


@router.get("/{cid}/messages", response_model=list[MessageOut])
def list_messages(
    cid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    _owned_conversation(db, cid, user)
    msgs = db.scalars(
        select(Message)
        .where(Message.conversation_id == cid)
        .order_by(Message.created_at.asc(), Message.id.asc())
    ).all()
    return [MessageOut.model_validate(m) for m in msgs]
