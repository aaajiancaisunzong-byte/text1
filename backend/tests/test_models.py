from app.models import User, Conversation, Message


def test_tables_and_columns(session):
    u = User(username="u1", password_hash="x")
    session.add(u)
    session.commit()
    c = Conversation(user_id=u.id, title="")
    session.add(c)
    session.commit()
    m = Message(
        conversation_id=c.id,
        role="assistant",
        content="你好",
        reasoning_content="想",
        citations=[{"url": "https://a", "title": "t"}],
        model="deepseek-flash",
        thinking=True,
        web_search=False,
    )
    session.add(m)
    session.commit()
    assert m.citations[0]["url"] == "https://a"
    assert c.user_id == u.id
