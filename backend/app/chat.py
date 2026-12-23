from datetime import UTC, datetime, timedelta

import httpx

from app.config import get_settings
from app.models import Message

MODELS = {"deepseek-flash", "deepseek-v4-pro"}
TOOLS = [{"type": "deepseek_web_search"}, {"type": "deepseek_read_url"}]

WEEKDAYS = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"]

# The model has no clock: without this it answers "今天几号" from its training
# data. Keep the prompt short so it costs almost nothing per request.
_DATE_PROMPT = (
    "今天是 {date} {weekday}，当前时间 {time}（{tz}）。"
    "涉及今天、现在、本周等时间问题，一律以上述时间为准，不要依据训练数据推断日期。"
)


def current_date_prompt(now: datetime | None = None, timezone_offset_hours: int = 8) -> str:
    moment = now or datetime.now(UTC)
    local = moment.astimezone(UTC) + timedelta(hours=timezone_offset_hours)
    tz_label = f"UTC+{timezone_offset_hours}" if timezone_offset_hours >= 0 else f"UTC{timezone_offset_hours}"
    return _DATE_PROMPT.format(
        date=local.strftime("%Y-%m-%d"),
        weekday=WEEKDAYS[local.weekday()],
        time=local.strftime("%H:%M"),
        tz=tz_label,
    )


def build_upstream_body(
    history: list[Message],
    content: str,
    model: str,
    thinking: bool,
    web_search: bool,
    now: datetime | None = None,
    timezone_offset_hours: int = 8,
    user_context: str = "",
) -> dict:
    system_parts = [current_date_prompt(now, timezone_offset_hours)]
    if user_context.strip():
        system_parts.append(user_context.strip())

    messages = [{"role": "system", "content": "\n".join(system_parts)}]
    for m in history:
        messages.append({"role": m.role, "content": m.content})
    messages.append({"role": "user", "content": content})

    body: dict = {
        "model": model,
        "messages": messages,
        "stream": True,
        "thinking": {"type": "enabled" if thinking else "disabled"},
    }
    if web_search:
        body["tools"] = TOOLS
    return body


_client: httpx.AsyncClient | None = None


def get_http_client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        settings = get_settings()
        _client = httpx.AsyncClient(
            base_url=settings.deepseek_base_url,
            timeout=httpx.Timeout(300.0, connect=15.0),
        )
    return _client
