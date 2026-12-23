# DeepSeek 聊天页 — 设计文档

日期：2026-12-23
状态：待审批

## 1. 意图与背景

按 `deepseekai助手对话设计文档.docx` 的要求，交付一套 DeepSeek 风格的聊天页面，并满足配套的开发规范评分项（规格/计划文档、gitflow、远程分支保护、Docker 容器化）。约束是用户要在 3.5 小时内看到可运行成果。

文档要求的功能：用户登录注册、SSE 流式对话、会话管理（列表/新建/删除/重命名）、深度思考、联网搜索、Markdown 流式渲染、切换 Flash / V4 Pro 模型。三项 AI 能力均由官方 API 真实支持，不做假数据。

## 2. 目标 / 非目标 / 反目标

**目标**
- 7 项功能全部本地可运行、可演示，无报错
- 产出规格设计文件与计划文档（本文件 + plan）
- 严格遵守 gitflow：main 只用于初始提交与最终合并，dev 开发，feature 分支按任务切分
- 远程仓库 main 保护；功能完成后推 dev、开 PR 合 main
- Dockerfile ×2 + docker compose 三容器（前端、后端、MySQL）

**非目标**
- 文档插图 2、3 的"学生列表/下拉框"演示页与本项目无关，不实现
- 不做流式输出的"重新生成"（参考图有此按钮，文档未要求）
- 不做邮箱验证、第三方登录、头像上传、多文件上传、语音
- 不做管理后台、用量统计、余额显示（参考图里的余额栏不实现）

**反目标**
- 用假数据/伪造搜索糊弄演示
- 因赶时间跳过测试或跳过 gitflow
- 在 main 上直接开发

## 3. 约束

- 时间：总计 3.5 小时，含设计、计划、开发、测试、容器化、推送
- 环境：Windows 11、Node 24、Python 3.13、git 2.55；Docker 已装但守护进程需用户启动；本机无 MySQL
- DeepSeek Key 仅存后端 `.env`（不进仓库），前端不接触
- 模型 ID：`deepseek-flash`、`deepseek-v4-pro`（官方当前命名）
- 深度思考：`thinking: {type: enabled|disabled}`；**注意思考模式默认开启**，关闭时必须显式传 `disabled`
- 联网：Chat Completions 中声明 `tools: [{type:"deepseek_web_search"},{type:"deepseek_read_url"}]`
- 卡在同一个问题 15 分钟以上：换方法或派子智能体，不硬磕

## 4. 方案与选定

- **方案 A**：后端自研精简事件协议（开始/思考增量/正文增量/引用/搜索/结束/错误）。
- **方案 B**：后端原样透传上游 OpenAI 格式 chunk，前端解析 `delta.content` / `delta.reasoning_content`，收尾补一条自定义事件承载引用与消息 ID。
- **方案 C**：前端用 Vercel AI SDK `useChat`。思考与引用需自定义数据块，引入大依赖只省少量代码，SSE 评分点被库掩盖。

**选定 B。** 理由：省时最明显（少一层后端翻译），前端解析逻辑独立成 `lib/sse.ts` 仍可单测，后端用假上游流测透传与落库，思考/正文/引用各自可断言。A 多半天成本，C 不符合评分与时间约束。

## 5. 架构

```
浏览器 (React + Vite + TS)
   │  REST: /api/auth /api/conversations   SSE: POST /api/chat/stream (fetch + ReadableStream)
   ▼
FastAPI (uvicorn)
   │  httpx 流式转发  →  https://api.deepseek.com/chat/completions
   ▼
MySQL 8（users / conversations / messages）
```

Compose 三容器：`frontend`（nginx 托管构建产物并反代 /api 到 backend）、`backend`（uvicorn）、`db`（mysql:8，数据卷持久化，健康检查）。本地开发时数据库连接同一套代码，开发期可用 Docker 起 mysql:8；测试期用 SQLite（SQLAlchemy 方言无关，仅测试提速，容器验证阶段回归 MySQL）。

## 6. 数据模型

- `users`: id, username(unique), password_hash(bcrypt), created_at
- `conversations`: id, user_id, title, created_at, updated_at
- `messages`: id, conversation_id, role(user|assistant), content, reasoning_content(nullable), citations(JSON nullable), model, thinking(bool), web_search(bool), created_at

会话标题：新建时为空，首条用户消息到达后取前 20 字作为标题；重命名覆盖。

## 7. API

- `POST /api/auth/register` {username,password} → {token,user}
- `POST /api/auth/login` → {token,user}
- `GET /api/auth/me` (Bearer)
- `GET /api/conversations` → 列表（按 updated_at 倒序）
- `POST /api/conversations` → 新建（空标题）
- `PATCH /api/conversations/{id}` {title}
- `DELETE /api/conversations/{id}`（连带消息）
- `GET /api/conversations/{id}/messages` → 历史（含 reasoning 与引用）
- `POST /api/chat/stream` {conversation_id, content, model, thinking, web_search}
  - 校验会话归属；保存用户消息；调用上游；边转发边累积；结束时保存助手消息
  - 响应 `text/event-stream`

## 8. SSE 协议（选定方案 B）

上游 chunk 逐条原样转发：`data: <json>\n\n`，结束为 `data: [DONE]`。补充两类自定义事件：

- 收尾：`data: {"type":"done","message_id":N,"citations":[...]}`（citations 取上游 annotations，可能为空）
- 错误：`data: {"type":"error","message":"..."}`

前端 `lib/sse.ts` 规则：
- `delta.reasoning_content` → 思考区增量
- `delta.content` → 正文增量（Markdown 流式渲染）
- `delta` 中出现 `server_tool_calls` / `tool_calls` 或收尾事件 → 显示"正在搜索/已搜索"
- `type:done` → 落定消息 ID 与引用列表
- `type:error` / 非 2xx → 错误提示，保留已输出内容

认证：JWT (HS256, 24h)，Bearer 头；前端存 localStorage。不能用 EventSource（无法带 POST 与 Authorization），统一用 fetch 读流。

## 9. 前端

- 页面：登录 / 注册 / 聊天（未登录跳登录）
- 聊天页结构对齐参考图：左侧会话列表（+ 新建对话、重命名、删除），右侧消息区（思考折叠块、Markdown 正文、引用链接），底部输入区（深度思考、联网搜索开关，模型下拉 Flash / V4 Pro，发送按钮），助手消息带"复制"
- 技术：React 18 + TS + Vite；`react-markdown` + `remark-gfm` 渲染流式文本（每个增量重渲染，配代码块样式）；无 UI 组件库，手写 CSS 贴近参考图（浅色侧栏、白色主区、蓝色强调）
- 登录态：简单 Context + localStorage token

## 10. 测试计划（TDD：测试先行）

- 后端 pytest + httpx MockTransport 假上游：
  1. 注册/登录/错误密码/重复用户名
  2. 会话 CRUD 与归属隔离（A 用户不能访问 B 的会话）
  3. 流式接口：假上游下发 reasoning→content→annotations→DONE，断言响应 SSE 形状、助手消息落库（含 reasoning 与引用）、用户消息落库、标题生成、上游错误转 error 事件
  4. 思考关闭时请求体含 `thinking.disabled`；联网开启时请求体含 tools
- 前端 Vitest：
  1. `lib/sse.ts`：分块拼装、思考/正文分流、done 带引用、error
  2. 认证表单基本校验
- 手工验收：7 项功能逐一在浏览器验证；错误提示、刷新后历史回显
- 容器验收：`docker compose up` 三容器健康，注册→对话（思考/联网/两模型）一通跑通

## 11. Gitflow（Agent 严格执行）

1. main 仅一次初始提交（文档），随后不直接提交
2. 创建 dev
3. 每个任务：`feature/<task>` 从 dev 切出 → TDD 开发 → 测试通过 → 合并回 dev（`--no-ff`）
4. 全部完成：推 dev 到远程 → 开 PR → 合并 main
5. 远程 main 设置保护（禁止直接推送/删除，合并需 PR）
6. 提交信息中文、Conventional Commits 风格（feat/fix/test/docs/chore）

远程平台（GitHub 或 Gitee）与账号在推送阶段向用户确认。

## 12. Docker

- `backend/Dockerfile`: python:3.12-slim，装依赖，uvicorn 启动，非 root 用户
- `frontend/Dockerfile`: node:20-alpine 构建 → nginx:alpine 托管，nginx.conf 反代 `/api` 到 backend
- `docker-compose.yml`: db(mysql:8, healthcheck, volume) / backend(depends_on healthy) / frontend(ports 8080)
- `.env.example` 给 compose 用；真实 key 由用户提供后写本地 `.env`

## 13. 时间预算（3.5h）

| 阶段 | 预算 |
|---|---|
| 设计 + 计划 + 初始化仓库 | 25 min |
| 后端 auth + 会话 | 40 min |
| 后端流式 + 测试 | 40 min |
| 前端骨架 + 登录 + 会话列表 | 40 min |
| 前端 SSE/Markdown/思考/引用/模型切换 | 40 min |
| 联调 + 手工验收 | 20 min |
| Docker + compose 验证 | 20 min |
| 推远程 + PR + 保护设置 | 15 min |

## 14. 留给 builder 的决定

- 测试库用 SQLite（速度），容器阶段回归 MySQL
- 上游工具事件若流式字段与文档示例不一致，以兼容解析为准，不追加协议
- 错误文案统一中文；UI 细节按参考图近似，不做像素级复刻
