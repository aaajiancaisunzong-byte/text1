# DeepSeek 聊天页

React + FastAPI + MySQL 实现的 DeepSeek 风格聊天应用：登录注册、SSE 流式对话、会话管理、深度思考、联网搜索、Markdown 渲染、Flash / V4 Pro 模型切换。

## 目录

- `backend/` — FastAPI 服务（`app/routers` 下 auth / conversations / chat）
- `frontend/` — React + Vite 前端（`src/lib/sse.ts` 为流式协议解析）
- `docs/superpowers/specs/` — 设计文档
- `docs/superpowers/plans/` — 实施计划
- `docker-compose.yml` — 前端 / 后端 / MySQL 三容器编排

## 本地启动（开发模式）

1. 启动 MySQL（本机 3306 被占用时映射到 3307）：

```bash
docker run -d --name ds-mysql -p 3307:3306 \
  -e MYSQL_ROOT_PASSWORD=root -e MYSQL_DATABASE=dschat \
  mysql:8.0 --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci
```

2. 后端：

```bash
cd backend
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt
cp .env.example .env   # 填入 DEEPSEEK_API_KEY，DATABASE_URL 指向本地 MySQL
.venv/Scripts/python -m uvicorn app.main:app --reload --port 8000
```

3. 前端：

```bash
cd frontend
npm install
npm run dev            # http://localhost:5173，/api 已代理到 8000
```

## 测试

```bash
cd backend && .venv/Scripts/python -m pytest tests/ -v
cd frontend && npx vitest run && npx tsc --noEmit
```

## 配置项（backend/.env）

| 变量 | 说明 |
| --- | --- |
| `DATABASE_URL` | SQLAlchemy 连接串，MySQL 示例 `mysql+pymysql://root:root@127.0.0.1:3307/dschat?charset=utf8mb4` |
| `DEEPSEEK_API_KEY` | DeepSeek 开放平台 Key，仅后端持有 |
| `DEEPSEEK_BASE_URL` | 默认 `https://api.deepseek.com` |
| `JWT_SECRET` | JWT 签名密钥 |
| `CORS_ORIGINS_RAW` | 逗号分隔的前端来源 |

## 已知平台限制

`deepseek-v4-pro` 不支持服务端联网工具，选择 V4 Pro 时联网开关会被禁用；后端对 `V4 Pro + 联网` 请求返回 400 并给出中文提示。深度思考两个模型都支持。

## 容器化

见 `docker-compose.yml` 与根目录 `.env.example`：

```bash
cp .env.example .env      # 填 DEEPSEEK_API_KEY / JWT_SECRET
docker compose up -d --build
# 前端 http://localhost:8080，后端 http://localhost:8000，MySQL 3306
```
