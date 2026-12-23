from datetime import UTC, datetime, timedelta

from app.chat import build_upstream_body
from app.models import Message

SHANGHAI = UTC  # CST = UTC+8; expressed explicitly below for clarity


def _now() -> datetime:
    return datetime(2026, 12, 23, 10, 30, tzinfo=UTC)


def test_system_prompt_carries_current_date():
    body = build_upstream_body(
        [], "今天几号？", "deepseek-flash", thinking=True, web_search=False,
        now=_now(), timezone_offset_hours=8,
    )
    assert body["messages"][0]["role"] == "system"
    prompt = body["messages"][0]["content"]
    assert "2026-12-23" in prompt
    assert "星期三" in prompt


def test_system_prompt_shows_local_time_not_utc():
    # 2026-12-23 23:30 UTC is already 2026-12-24 07:30 in UTC+8.
    late = datetime(2026, 12, 23, 23, 30, tzinfo=UTC)
    body = build_upstream_body(
        [], "几号", "deepseek-flash", thinking=True, web_search=False,
        now=late, timezone_offset_hours=8,
    )
    prompt = body["messages"][0]["content"]
    assert "2026-12-24" in prompt
    assert "星期四" in prompt


def test_date_prompt_is_first_and_history_preserved():
    history = [Message(role="assistant", content="旧回复")]
    body = build_upstream_body(
        history, "继续", "deepseek-flash", thinking=True, web_search=False,
        now=_now(), timezone_offset_hours=8,
    )
    roles = [m["role"] for m in body["messages"]]
    assert roles == ["system", "assistant", "user"]
    assert body["messages"][1]["content"] == "旧回复"
    assert body["messages"][2]["content"] == "继续"


def test_system_prompt_written_in_chinese():
    body = build_upstream_body(
        [], "几号", "deepseek-flash", thinking=True, web_search=False,
        now=_now(), timezone_offset_hours=8,
    )
    prompt = body["messages"][0]["content"]
    assert "今天是" in prompt
    assert "无法获取" not in prompt
