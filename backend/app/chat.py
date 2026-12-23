import httpx

from app.config import get_settings
from app.models import Message

MODELS = {"deepseek-flash", "deepseek-v4-pro"}
TOOLS = [{"type": "deepseek_web_search"}, {"type": "deepseek_read_url"}]


def build_upstream_body(
    history: list[Message],
    content: str,
    model: str,
    thinking: bool,
    web_search: bool,
) -> dict:
    messages = []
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
