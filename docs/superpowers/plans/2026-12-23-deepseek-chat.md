# DeepSeek 聊天页 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 3.5 小时内交付一套本地可运行、可测试的 DeepSeek 风格聊天页（登录注册、SSE 流式、会话管理、深度思考、联网搜索、Markdown 渲染、模型切换），并完成 gitflow 推送、PR 与 Docker 三容器部署。

**Architecture:** React + Vite + TS 前端，FastAPI 后端透传 DeepSeek Chat Completions 的 SSE 流（方案 B），MySQL 8 持久化用户/会话/消息。前端 `lib/sse.ts` 解析上游 chunk，思考/正文/引用分流；后端用 httpx 转发并用 MockTransport 测流。Dockerfile ×2 + compose 三容器（frontend/nginx、backend/uvicorn、db/mysql:8）。

**Tech Stack:** React 18、TypeScript、Vite、react-markdown、remark-gfm、FastAPI、SQLAlchemy 2.0、PyMySQL、PyJWT、bcrypt、httpx、pytest、pytest-asyncio、Vitest、Docker Compose。

**Spec:** `docs/superpowers/specs/2026-12-23-deepseek-chat-design.md`

## Global Constraints

- 时间：总计 3.5 小时；单处卡住 15 分钟 → 换方法或派子智能体
- 模型 ID 仅两个：`deepseek-flash`、`deepseek-v4-pro`；其他值 → 422
- 思考模式默认开启，关闭必须显式传 `thinking: {"type": "disabled"}`
- 联网：`tools: [{"type":"deepseek_web_search"},{"type":"deepseek_read_url"}]`
- DeepSeek Key 只在后端 `.env` / compose 环境变量，前端不得出现；`.gitignore` 包含 `.env`、`*.db`、`node_modules`、`dist`、`__pycache__`
- gitflow：main 只允许一次初始提交与最终 PR 合并；每任务 `feature/<task>` 从 dev 切出，合回 dev 用 `--no-ff`
- 提交信息中文 Conventional Commits：`feat|fix|test|docs|chore: ...`
- 消息正文上限 5000 字符，密码 8–64 字符，用户名 3–32 字符
- 所有 API 前缀 `/api`；认证 `Authorization: Bearer <JWT>`，HS256，24h
- 错误响应统一 `{"detail": "中文提示"}`
- 测试期数据库用 SQLite 内存库；本地/容器用 MySQL 8（utf8mb4）

## Review Focus

- 上游中途断开/超时：已输出内容保留、发 error 事件、助手消息落库为已收到部分（测试：Task 5 `test_stream_upstream_error`）
- 跨用户访问会话：返回 404 而非 403（测试：Task 4 `test_conversation_isolation`）
- UTF-8 多字节字符被网络分块切断：decoder 必须 `TextDecoder` + `stream:true`（测试：Task 7 `test_multibyte_split_across_chunks`）
- 过期/伪造 token：401 且前端回登录页（测试：Task 3 `test_me_with_bad_token`，前端 Task 8 手工项）
- 空消息/超长消息：422（测试：Task 5 `test_chat_validation`）
- MySQL 中文与 JSON 列：容器验收时发中文消息并含引用（Task 10 验收项）

---

### Task 1: 仓库初始化与 gitflow 骨架

**Files:**
- Create: `.gitignore`、`README.md`
- Create: `backend/.env.example`（内容留空占位，Task 2 填）
- Create: `frontend/.gitignore`？→ 合并进根 `.gitignore`

**Interfaces:**
- Produces: `main`（初始提交）、`dev` 分支，供所有后续任务切 feature

- [ ] **Step 1: 写 `.gitignore`**

```gitignore
node_modules/
dist/
__pycache__/
*.pyc
.venv/
.env
*.db
*.sqlite3
.pytest_cache/
.vite/
```

- [ ] **Step 2: 写 `README.md`**（项目简介、目录结构、本地启动两行命令占位，Task 9 补全）

- [ ] **Step 3: 初始化仓库与分支**

```bash
cd "D:/Desktop/test1"
git init -b main
git add .gitignore README.md docs
git commit -m "docs: 初始化仓库与设计文档"
git checkout -b dev
```

- [ ] **Step 4: 验证**

Run: `git branch -a && git log --oneline`
Expected: 当前在 `dev`，存在 `main` 与 `dev`，main 仅一条提交。

---

### Task 2: 后端骨架（配置、数据库、模型）

**Files:**
- Create: `backend/requirements.txt`、`backend/pytest.ini`、`backend/.env.example`
- Create: `backend/app/__init__.py`、`app/config.py`、`app/db.py`、`app/models.py`
- Test: `backend/tests/conftest.py`、`backend/tests/test_models.py`

**Interfaces:**
- Produces:
  - `app.config.get_settings() -> Settings`（属性：`database_url: str`、`deepseek_api_key: str`、`deepseek_base_url: str`、`jwt_secret: str`、`jwt_algorithm: str = "HS256"`、`access_token_expire_minutes: int = 1440`、`cors_origins: list[str]`）
  - `app.db.Base`、`app.db.SessionLocal`、`app.db.get_db()`（FastAPI 依赖，yield `Session`）、`app.db.get_db_factory()`（返回 `sessionmaker`，供流式生成器内部自建会话）
  - `app.models.User`（id, username unique, password_hash, created_at）
  - `app.models.Conversation`（id, user_id FK, title, created_at, updated_at）
  - `app.models.Message`（id, conversation_id FK, role, content, reasoning_content nullable, citations JSON nullable, model, thinking bool, web_search bool, created_at）

- [ ] **Step 0: 建 feature 分支**

```bash
git checkout dev && git checkout -b feature/backend-skeleton
```

- [ ] **Step 1: 写依赖清单 `requirements.txt`**

```
fastapi==0.115.*
uvicorn[standard]==0.34.*
sqlalchemy==2.0.*
pymysql==1.1.*
pyjwt==2.10.*
bcrypt==4.2.*
httpx==0.28.*
pydantic-settings==2.7.*
pytest==8.3.*
pytest-asyncio==0.25.*
```

`pytest.ini`:
```ini
[pytest]
asyncio_mode = auto
testpaths = tests
```

`.env.example`:
```
DATABASE_URL=sqlite:///./dev.db
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
JWT_SECRET=change-me
CORS_ORIGINS=http://localhost:5173,http://localhost:8080
```

- [ ] **Step 2: 写失败测试 `tests/conftest.py` + `tests/test_models.py`**

```python
# conftest.py
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from app.db import Base

@pytest.fixture()
def engine():
    e = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(e)
    yield e
    e.dispose()

@pytest.fixture()
def session(engine):
    return sessionmaker(bind=engine)()
```

```python
# test_models.py
from app.models import User, Conversation, Message

def test_tables_and_columns(session):
    u = User(username="u1", password_hash="x")
    session.add(u); session.commit()
    c = Conversation(user_id=u.id, title="")
    session.add(c); session.commit()
    m = Message(conversation_id=c.id, role="assistant", content="你好",
                reasoning_content="想", citations=[{"url": "https://a", "title": "t"}],
                model="deepseek-flash", thinking=True, web_search=False)
    session.add(m); session.commit()
    assert m.citations[0]["url"] == "https://a"
    assert c.user_id == u.id
```

- [ ] **Step 3: 运行确认失败**

Run: `cd backend && pip install -r requirements.txt && python -m pytest tests/test_models.py -v`
Expected: FAIL `ModuleNotFoundError: app.models`

- [ ] **Step 4: 实现 `config.py`、`db.py`、`models.py`**

`config.py`：`Settings(BaseSettings)` 从 `.env` 读取；`cors_origins` 用逗号拆分。
`db.py`：
```python
engine = create_engine(settings.database_url, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False)
def get_db(): ...  # yield SessionLocal(), finally close
def get_db_factory(): return SessionLocal
```
`models.py`：SQLAlchemy 2.0 `DeclarativeBase`，`Message.citations` 用 `JSON`，`Conversation.user_id` 外键 `ondelete="CASCADE"`，`Message.created_at` 默认 `datetime.utcnow`。

- [ ] **Step 5: 通过并提交**

Run: `python -m pytest tests/test_models.py -v` → PASS

```bash
git add backend && git commit -m "feat: 后端骨架与数据模型"
git checkout dev && git merge --no-ff feature/backend-skeleton -m "merge: 后端骨架"
```

---

### Task 3: 注册 / 登录 / 当前用户

**Files:**
- Create: `backend/app/security.py`、`app/schemas.py`、`app/deps.py`、`app/routers/__init__.py`、`app/routers/auth.py`、`app/main.py`
- Test: `backend/tests/test_auth.py`

**Interfaces:**
- Produces:
  - `app.security.hash_password(pw: str) -> str`、`verify_password(pw: str, hash: str) -> bool`、`create_access_token(user_id: int) -> str`、`decode_token(token: str) -> int | None`
  - `app.schemas`：`RegisterIn{username, password}`、`UserOut{id, username}`、`TokenOut{token, user: UserOut}`、`ConversationOut`、`MessageOut`（Task 4/5 复用）
  - `app.deps.get_current_user(creds = Depends(HTTPBearer()), db) -> User`，失败抛 401 `{"detail":"登录已失效，请重新登录"}`
  - 路由：`POST /api/auth/register`（201）、`POST /api/auth/login`、`GET /api/auth/me`
  - `app.main.app`（CORS、挂路由、`/api/healthz` → `{"status":"ok"}`）

- [ ] **Step 0: 切分支** `git checkout dev && git checkout -b feature/auth`

- [ ] **Step 1: 写失败测试 `tests/test_auth.py`**

用 `TestClient(app)` + 覆盖 `get_db` 为内存库会话。断言：
1. `test_register_and_login`：注册 201 返回 token 与 user；用同凭据 login 200；token 可访问 `/api/auth/me` 得到 `username`
2. `test_duplicate_username`：重复注册 → 409 `{"detail":"用户名已被占用"}`
3. `test_wrong_password`：错密码 → 401 `{"detail":"用户名或密码错误"}`
4. `test_short_password`：`"123"` → 422
5. `test_me_with_bad_token`：`"Bearer abc"` → 401

- [ ] **Step 2: 运行确认失败** `python -m pytest tests/test_auth.py -v` → FAIL

- [ ] **Step 3: 实现**

密钥：`bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()`；校验 `bcrypt.checkpw`。JWT 用 `jwt.encode({"sub": str(user_id), "exp": now+24h})`；`decode_token` 捕获异常返回 None。`deps` 中 `credentials.credentials` → decode → `db.get(User, id)`，为空或不存在均 401。注册密码 `min_length=8, max_length=64`，用户名 `min_length=3, max_length=32`。

- [ ] **Step 4: 通过并提交**

```bash
python -m pytest tests/test_auth.py -v   # PASS
git add backend && git commit -m "feat: 用户注册登录与 JWT 鉴权"
git checkout dev && git merge --no-ff feature/auth -m "merge: 用户认证"
```

---

### Task 4: 会话管理 CRUD

**Files:**
- Create: `backend/app/routers/conversations.py`
- Modify: `backend/app/main.py`（注册路由）
- Test: `backend/tests/test_conversations.py`

**Interfaces:**
- Consumes: `get_current_user`、`get_db`、`ConversationOut`/`MessageOut`
- Produces（全部需 Bearer）：
  - `GET /api/conversations` → `[ConversationOut]`（`updated_at` 倒序）
  - `POST /api/conversations` → 201 `ConversationOut`（title 为空串）
  - `PATCH /api/conversations/{cid}` `{title}` → `ConversationOut`（title 1–40 字符）
  - `DELETE /api/conversations/{cid}` → 204
  - `GET /api/conversations/{cid}/messages` → `[MessageOut]`（created_at 正序）
  - `ConversationOut{id, title, created_at, updated_at}`；`MessageOut{id, role, content, reasoning_content, citations, model, thinking, web_search, created_at}`

- [ ] **Step 0: 切分支** `git checkout dev && git checkout -b feature/conversations`

- [ ] **Step 1: 写失败测试**

1. `test_create_and_list`：建 2 个会话，列表按 updated_at 倒序
2. `test_rename`：改名后 GET 回显新标题；空标题 → 422
3. `test_delete_cascades`：删除后列表空、消息接口 404
4. `test_conversation_isolation`：用户 B 访问 A 的会话（GET messages/PATCH/DELETE）全部 404 `{"detail":"会话不存在"}`

- [ ] **Step 2: 运行确认失败** → FAIL（路由 404）

- [ ] **Step 3: 实现**

统一取会话辅助函数 `_owned_conversation(db, cid, user) -> Conversation`（无则 `raise HTTPException(404, "会话不存在")`）。删除用 `db.query(Message).filter_by(conversation_id=cid).delete()` 再删会话（避免依赖外键级联在 SQLite 的差异）。

- [ ] **Step 4: 通过并提交**

```bash
python -m pytest tests/test_conversations.py -v
git add backend && git commit -m "feat: 会话列表、新建、重命名、删除"
git checkout dev && git merge --no-ff feature/conversations -m "merge: 会话管理"
```

---

### Task 5: SSE 流式对话接口

**Files:**
- Create: `backend/app/chat.py`（上游请求构造与流解析）、`backend/app/routers/chat.py`
- Modify: `backend/app/main.py`（注册路由）
- Test: `backend/tests/test_chat_stream.py`

**Interfaces:**
- Consumes: models、`get_current_user`、`get_db_factory`
- Produces:
  - `app.chat.build_upstream_body(history: list[Message], content: str, model: str, thinking: bool, web_search: bool) -> dict`
  - `app.chat.get_http_client() -> httpx.AsyncClient`（依赖，测试可覆盖）
  - `POST /api/chat/stream` body `{conversation_id, content, model, thinking, web_search}` → `text/event-stream`
  - 事件：上游 chunk 原样 `data: <json>\n\n`；结束 `data: {"type":"done","message_id":N,"citations":[{"url","title"}]}\n\n`；异常 `data: {"type":"error","message":"..."}\n\n`

- [ ] **Step 0: 切分支** `git checkout dev && git checkout -b feature/chat-stream`

- [ ] **Step 1: 写失败测试**（MockTransport 假上游）

```python
UPSTREAM = "\n".join([
  'data: {"choices":[{"delta":{"reasoning_content":"先想"}}]}',
  'data: {"choices":[{"delta":{"content":"你好"}}]}',
  'data: {"choices":[{"delta":{"content":"，世界"}}]}',
  'data: {"choices":[{"delta":{"content":""},"finish_reason":"stop"}]}',
  'data: [DONE]', "", ""])

def upstream_handler(request):
    return httpx.Response(200, content=UPSTREAM, headers={"content-type": "text/event-stream"})

app.dependency_overrides[get_http_client] = lambda: httpx.AsyncClient(
    transport=httpx.MockTransport(upstream_handler), base_url="http://up")
```

1. `test_stream_passthrough_and_persist`：`async with client.stream(POST ...)` 依次收到上游 data 行与 `type:done`；结束后查库：用户消息已存、助手消息 content=="你好，世界"、reasoning_content=="先想"、model 正确；会话标题==用户消息前 20 字
2. `test_stream_citations`：上游末尾补 `delta.annotations=[{"type":"url_citation","url_citation":{"url":"https://a","title":"A"}}]` → done 事件 citations 含该项，助手消息 citations 落库
3. `test_stream_thinking_disabled`：`thinking=false` 时捕获发往上游的 JSON（handler 里记录 `request.content`）含 `"thinking":{"type":"disabled"}`；`web_search=true` 时含两个 tools
4. `test_stream_upstream_error`：handler 返回 500 → 收到 `type:error`，助手消息落库 content 为空串（不写半截？→ 已收到的部分照存，空则存空串）
5. `test_chat_validation`：空 content 或 >5000 字符 → 422；`model="x"` → 422；会话不属于自己 → 404

- [ ] **Step 2: 运行确认失败** → FAIL

- [ ] **Step 3: 实现**

- 端点内：校验会话归属、`model in {"deepseek-flash","deepseek-v4-pro"}`、content 非空且 ≤5000；插入 user 消息，若会话 title 为空 → `content[:20]`，`updated_at` 更新
- 生成器内**新开** `db_factory()()`；`async with client.stream("POST", "/chat/completions", json=body, headers={"Authorization": f"Bearer {key}"})`；对每行：以 `data: ` 开头的原样 `yield line + "\n\n"`，同时 `json.loads` 累积 `delta.content`、`delta.reasoning_content`、`delta.annotations`（去重 url）；`[DONE]` 跳出并落库助手消息后 yield done；`httpx.HTTPError`/非 200 → 落库已收部分（有 content 才存）并 yield error；`finally: db.close()`
- 思考关闭时 `thinking={"type":"disabled"}`，开启时 `{"type":"enabled"}`；tools 仅当 web_search；历史消息带 content 与（当 web_search 时）reasoning_content

- [ ] **Step 4: 通过并提交**

```bash
python -m pytest tests/ -v
git add backend && git commit -m "feat: SSE 流式对话接口与落库"
git checkout dev && git merge --no-ff feature/chat-stream -m "merge: 流式对话"
```

---

### Task 6: 前端骨架、登录注册页

**Files:**
- Create: `frontend/package.json`、`vite.config.ts`、`tsconfig.json`、`index.html`
- Create: `src/main.tsx`、`src/App.tsx`、`src/api.ts`、`src/auth.tsx`、`src/pages/LoginPage.tsx`、`src/styles.css`（基础）
- Test: `src/auth.test.ts`（Vitest，表单校验逻辑）

**Interfaces:**
- Produces:
  - `src/api.ts`：`request<T>(path, opts) -> Promise<T>`（自动带 Bearer，非 2xx 抛 `ApiError(detail)`）、`register(username, password)`、`login(...)`、`me()`、`listConversations()`、`createConversation()`、`renameConversation(id, title)`、`deleteConversation(id)`、`getMessages(id)`
  - `src/auth.tsx`：`AuthProvider`、`useAuth()` → `{user, token, login, logout}`（localStorage `ds_token`）
  - `src/App.tsx`：无 token 渲染 `LoginPage`，有 token 渲染 `ChatPage`（Task 8）

- [ ] **Step 0: 切分支** `git checkout dev && git checkout -b feature/frontend-auth`

- [ ] **Step 1: 初始化**

```bash
cd frontend
npm create vite@latest . -- --template react-ts   # 已有文件时手动写 package.json
npm i
npm i -D vitest jsdom
```
`vite.config.ts` 加 `server.proxy = { "/api": "http://localhost:8000" }` 与 `test: { environment: "jsdom", globals: true }`。

- [ ] **Step 2: 写失败测试 `src/auth.test.ts`**

```ts
import { validateCredentials } from "./auth";
it("拒绝过短密码", () => {
  expect(validateCredentials("ab", "123")).toBe("用户名至少 3 个字符");
});
it("密码不足 8 位", () => {
  expect(validateCredentials("abc", "1234567")).toBe("密码至少 8 个字符");
});
it("通过", () => {
  expect(validateCredentials("abc", "12345678")).toBeNull();
});
```

Run: `npx vitest run src/auth.test.ts` → FAIL

- [ ] **Step 3: 实现**

`validateCredentials(u, p) -> string | null`（顺序：用户名长度、密码长度）。LoginPage：标题、用户名/密码输入、主按钮"登录"、次按钮"注册"（切换 mode）、错误红字显示 `detail`。`api.ts` 用 `fetch`，body JSON，`detail` 提取错误。

- [ ] **Step 4: 通过并提交**

```bash
npx vitest run src/auth.test.ts   # PASS
git add frontend && git commit -m "feat: 前端骨架与登录注册页"
git checkout dev && git merge --no-ff feature/frontend-auth -m "merge: 前端登录注册"
```

---

### Task 7: SSE 解析模块（思考/正文/引用/错误）

**Files:**
- Create: `frontend/src/lib/sse.ts`
- Test: `frontend/src/lib/sse.test.ts`

**Interfaces:**
- Produces:
  - `type Citation = { url: string; title: string | null }`
  - `type ChatEvent = {kind:"reasoning";text:string} | {kind:"content";text:string} | {kind:"done";messageId:number;citations:Citation[]} | {kind:"error";message:string}`
  - `createSseDecoder(): { decode(chunk: Uint8Array): string }`（内部 `TextDecoder("utf-8")` + `{stream:true}`）
  - `createSseParser(): { push(text: string): ChatEvent[] }`（按 `\n` 切行，忽略空行与非 `data:` 行，`[DONE]` 忽略，JSON 解析失败静默跳过）
  - `streamChat(body, token, onEvent): Promise<void>`（放在 `src/api.ts`，消费以上两者）

- [ ] **Step 0: 切分支** `git checkout dev && git checkout -b feature/sse-parser`

- [ ] **Step 1: 写失败测试 `sse.test.ts`**

1. `test_shapes`：`delta.reasoning_content`→reasoning；`delta.content`→content；`{"type":"done","message_id":7,"citations":[...]}`→done；`{"type":"error","message":"x"}`→error
2. `test_split_lines`：一次 push `data: {"choi`、再 push `ces":[...]}\n\n` 才产出事件
3. `test_multibyte_split_across_chunks`：decoder 喂 `"你好"` 的 UTF-8 字节切成两半（`[0xE4,0xBD,0xA0,0xE7]` + `[0x9C,0xA8]`？不跨字节 → 用 `[0xE4,0xBD]`、`[0xA0]`），拼出 `"你"`
4. `test_malformed_ignored`：`data: {bad json}` 不抛错、无事件
5. `test_citations_headless`：done 中 citations 缺 title → `title: null`

- [ ] **Step 2: 确认失败** `npx vitest run src/lib/sse.test.ts` → FAIL

- [ ] **Step 3: 实现**（按上述签名；parser 内部保留尾行缓冲）
- [ ] **Step 4: 通过并提交**

```bash
npx vitest run src/lib/sse.test.ts
git add frontend && git commit -m "feat: SSE 流解析模块"
git checkout dev && git merge --no-ff feature/sse-parser -m "merge: SSE 解析"
```

---

### Task 8: 聊天页（会话列表、消息区、输入区）

**Files:**
- Create: `src/pages/ChatPage.tsx`、`src/components/ConversationList.tsx`、`src/components/MessageList.tsx`、`src/components/ReasoningBlock.tsx`、`src/components/MessageInput.tsx`、`src/components/Citations.tsx`
- Modify: `src/api.ts`（加 `streamChat`）、`src/styles.css`
- Test: `src/lib/chatState.test.ts`（纯函数测试）

**Interfaces:**
- Consumes: Task 6 的 api 函数、Task 7 的 `createSseDecoder/createSseParser`、`MessageOut` 类型
- Produces:
  - `src/lib/chatState.ts`：`applyEvent(msg: DraftMessage, ev: ChatEvent) -> DraftMessage`（reasoning/content 追加、done 设 id+citations、error 设 error 字段）；`DraftMessage{id?,role:"assistant",content,reasoning,toolActive,citations,error}`
  - UI：左侧列表项（hover 显示"重命名/删除"按钮，重命名用内联输入或 `prompt()` 均可）；右侧助手消息结构：`ReasoningBlock`（"已深度思考（点击展开）"折叠）、Markdown 正文、`Citations`（"参考来源"列表，链接 `target=_blank`）、"复制"按钮；用户消息右侧气泡
  - 输入区：textarea + 两个开关按钮（"深度思考""联网搜索"，激活高亮）+ select（`DeepSeek-Flash` / `DeepSeek-V4-Pro`）+ 发送；发送中禁用、流式时正文逐字出现

- [ ] **Step 0: 切分支** `git checkout dev && git checkout -b feature/chat-page`

- [ ] **Step 1: 写失败测试 `chatState.test.ts`**

1. reasoning 事件追加到 reasoning，content 不混入正文
2. done 事件设置 messageId 与 citations
3. error 事件保留已输出正文并设置 error
4. 无 messageId 前 id 保持 undefined

Run: `npx vitest run src/lib/chatState.test.ts` → FAIL

- [ ] **Step 2: 实现 `chatState.ts`**，再写 UI 组件。

`streamChat` 实现要点：`fetch("/api/chat/stream", {method:"POST", headers:{Authorization, "Content-Type":"application/json"}, body: JSON.stringify(payload)})`；非 2xx → 读 JSON 抛 ApiError；`res.body.getReader()` 循环 `decoder.decode(value)` → `parser.push(text)` → 逐个 `onEvent`。

- [ ] **Step 3: 测试与类型检查**

Run: `npx vitest run && npx tsc --noEmit`
Expected: 全绿，无类型错误

- [ ] **Step 4: 提交**

```bash
git add frontend && git commit -m "feat: 聊天页与会话列表"
git checkout dev && git merge --no-ff feature/chat-page -m "merge: 聊天页"
```

---

### Task 9: 本地联调与手工验收

**Files:**
- Modify: `README.md`（启动说明、环境变量、验收步骤）
- Create: `backend/.env`（本地真实 Key，不入库）

**Interfaces:**
- Consumes: 全部后端与前端

- [ ] **Step 0: 切分支** `git checkout dev && git checkout -b feature/integration`

- [ ] **Step 1: 起数据库**

```bash
docker desktop start    # 若守护进程未起，请用户启动 Docker Desktop
docker run -d --name ds-mysql -p 3306:3306 \
  -e MYSQL_ROOT_PASSWORD=root -e MYSQL_DATABASE=dschat \
  mysql:8.0 --character-set-server=utf8mb4
```
`.env` 设 `DATABASE_URL=mysql+pymysql://root:root@localhost:3306/dschat?charset=utf8mb4` 与 `DEEPSEEK_API_KEY=<用户提供的 Key>`

- [ ] **Step 2: 起后端** `cd backend && uvicorn app.main:app --reload --port 8000`
- [ ] **Step 3: 起前端** `cd frontend && npm run dev` → http://localhost:5173
- [ ] **Step 4: 手工验收清单**（逐项通过再继续）

1. 注册新用户 → 自动进入聊天页；退出后重登成功；错密码提示中文
2. 新建会话、发消息 → 正文逐字流式输出，Markdown（含代码块/列表/表格）渲染正确
3. 开启深度思考 → 思考块出现并可展开/折叠，正文在其后输出
4. 开启联网搜索 → 出现搜索/引用，正文末尾"参考来源"链接可点
5. 切换 V4 Pro 发送 → 正常回答；切回 Flash 正常
6. 会话重命名、删除；刷新页面后历史（含思考与引用）回显
7. 后端日志无异常堆栈；浏览器 Network 中 `/api/chat/stream` 为 `text/event-stream`

- [ ] **Step 5: 提交**

```bash
python -m pytest tests/ -v && (cd ../frontend && npx vitest run)
git add README.md && git commit -m "docs: 补全本地启动与验收说明"
git checkout dev && git merge --no-ff feature/integration -m "merge: 本地联调"
```

---

### Task 10: Docker 容器化（三容器）

**Files:**
- Create: `backend/Dockerfile`、`backend/.dockerignore`、`frontend/Dockerfile`、`frontend/nginx.conf`、`frontend/.dockerignore`、`docker-compose.yml`、`.env.example`（根）

**Interfaces:**
- Consumes: 后端 `app.main:app`、前端构建产物 `dist/`

- [ ] **Step 0: 切分支** `git checkout dev && git checkout -b feature/docker`

- [ ] **Step 1: 写 `backend/Dockerfile`**

```dockerfile
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
RUN useradd -m appuser
USER appuser
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

- [ ] **Step 2: 写 `frontend/Dockerfile` 与 `nginx.conf`**

```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci || npm install
COPY . .
RUN npm run build
FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
```

`nginx.conf`：`location /api/ { proxy_pass http://backend:8000; proxy_buffering off; proxy_read_timeout 600s; }`，`location / { try_files $uri /index.html; }`（`proxy_buffering off` 是 SSE 关键）。

- [ ] **Step 3: 写 `docker-compose.yml`**

```yaml
services:
  db:
    image: mysql:8.0
    environment:
      MYSQL_ROOT_PASSWORD: ${MYSQL_ROOT_PASSWORD}
      MYSQL_DATABASE: ${MYSQL_DATABASE}
    command: --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci
    volumes: [dbdata:/var/lib/mysql]
    healthcheck:
      test: ["CMD", "mysqladmin", "ping", "-h", "localhost", "-p${MYSQL_ROOT_PASSWORD}"]
      interval: 5s
      retries: 20
    ports: ["3306:3306"]
  backend:
    build: ./backend
    environment:
      DATABASE_URL: mysql+pymysql://root:${MYSQL_ROOT_PASSWORD}@db:3306/${MYSQL_DATABASE}?charset=utf8mb4
      DEEPSEEK_API_KEY: ${DEEPSEEK_API_KEY}
      JWT_SECRET: ${JWT_SECRET}
      CORS_ORIGINS: http://localhost:8080
    depends_on:
      db: { condition: service_healthy }
    ports: ["8000:8000"]
  frontend:
    build: ./frontend
    depends_on: [backend]
    ports: ["8080:80"]
volumes:
  dbdata:
```

根 `.env.example`：`MYSQL_ROOT_PASSWORD / MYSQL_DATABASE=dschat / DEEPSEEK_API_KEY= / JWT_SECRET=`

- [ ] **Step 4: 构建并验收**

```bash
cp .env.example .env && 填入真实 Key
docker compose up -d --build
docker compose ps          # 三容器 running / db healthy
curl -s localhost:8080/api/healthz
```
浏览器 http://localhost:8080 跑一遍 Task 9 的 7 项清单（含中文消息与联网引用），确认 MySQL 落库中文正常。

- [ ] **Step 5: 提交**

```bash
git add backend frontend docker-compose.yml .env.example && git commit -m "chore: Dockerfile 与三容器编排"
git checkout dev && git merge --no-ff feature/docker -m "merge: 容器化部署"
```

---

### Task 11: 推送远程、PR 合并、分支保护

**Files:** 无新增

**Interfaces:**
- Consumes: 本地 `dev` 全量提交

- [ ] **Step 0: 问用户远程平台与仓库地址**（GitHub 或 Gitee），按平台执行下列一种

**GitHub（需 `gh auth status` 已登录）**
```bash
git remote add origin <repo-url>
git push -u origin main
git push origin dev
gh pr create --base main --head dev --title "feat: DeepSeek 聊天页" --body "功能、测试、容器化说明"
gh pr merge --merge --delete-branch=false
gh api -X PUT repos/{owner}/{repo}/branches/main/protection \
  -f required_status_checks=null \
  -f enforce_admins=false \
  -F required_pull_request_reviews[required_approving_review_count]=0 \
  -F allow_force_pushes=false -F allow_deletions=false
```
（若为私有免费仓库且保护接口不可用，改在网页 Settings→Branches 勾选 PR 必需、禁删除、禁强推，截图存档）

**Gitee**
```bash
git remote add origin <repo-url> && git push -u origin main && git push origin dev
```
网页发起 dev→main 的 Pull Request 并合并；随后 仓库设置→分支保护：保护 `main`（禁止推送/删除、合并需 PR）

- [ ] **Step 1: 验证**

Run: `git log --oneline --graph --all -15` 与远程网页分支保护页
Expected: main 含 dev 合并记录；main 显示受保护徽标

- [ ] **Step 2: 最终检查（evidence-based）**

```bash
cd backend && python -m pytest tests/ -v
cd ../frontend && npx vitest run && npx tsc --noEmit
docker compose ps
```
全部通过后向用户报告：功能清单、测试结果、PR 链接、保护设置截图路径。

---

## Self-Review

- **Spec coverage:** 7 项功能 → Task 3（登录注册）、5（流式+思考+联网+模型）、8（Markdown/思考块/引用/切换/会话 UI）、4（会话管理）；规范项 → Task 1（gitflow）、2/9（规格+计划文档随仓库）、10（Dockerfile×2+compose 三容器）、11（远程保护+PR）。全部有对应任务。
- **Type consistency:** `ChatEvent`、`ConversationOut`、`MessageOut`、`DraftMessage`、`applyEvent` 在各任务命名一致；`get_db_factory` 专为流式生成器会话生命周期引入。
- **Review Focus:** 六条均落到了具体测试或验收步骤（见上表）。
- **Proportion:** 计划与设计文档体量相当，代码块仅保留签名与关键断言。
