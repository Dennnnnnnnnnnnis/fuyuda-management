# 富渔达项目 Agent 入口

## 必读顺序

1. `README.md`
2. `docs/README.md`
3. `docs/01-project/需求规格说明书.md`
4. `docs/10-records/开发记录.md`

修改具体模块时，再读取对应模块文档、`docs/03-data/数据模型.md`、`docs/05-api/API索引.md` 和 `docs/08-testing/测试计划.md`。

## 当前技术栈

- 前端：React + TypeScript + Vite。
- 后端：Express + TypeScript。
- 本地数据库：SQLite 文件数据库，路径由 `DATABASE_URL` 指定。
- 生产部署目标：Docker Compose，可替换为 PostgreSQL 适配层后上线。

## 开发边界

- 正式业务数据必须通过后端 API 写入数据库，不使用 localStorage 作为正式数据源。
- 本期不做公开注册、OCR、质检放行、复杂 MES 工序、财务总账、多租户和硬件联调。
- AI 只通过后端受控工具查询、生成草稿或建议，不直接写业务表。
- 涉及库存、到货、付款、生产、出库、收款的修改必须保留事务和审计。

## Cursor Cloud specific instructions

依赖安装由启动更新脚本 (`npm install`) 完成，`postinstall` 会自动 `npm rebuild better-sqlite3`。命令清单见 `README.md` 和 `package.json`。

服务与端口：
- 后端 API：Express（`tsx watch`），端口 `4100`，健康检查 `GET /api/health`。
- 前端 Web：Vite dev server，端口 `5173`，通过 `/api` 代理到 `4100`。
- 二者由 `npm run dev`（concurrently）同时启动。

关键注意事项（非显而易见）：
- 后端不会自动加载 `.env`（代码里没有 dotenv，`dev:api` 也没有 `--env-file`）。运行 `npm run dev` 前必须先把变量导出到进程环境，例如：`set -a; . ./.env; set +a; npm run dev`。否则首次建库时 `seed()` 会因缺少 `ADMIN_INITIAL_PASSWORD` 直接抛错并退出。
- 首次运行前需要有 `.env`（`cp .env.example .env`），并在其中设置非空的 `ADMIN_INITIAL_PASSWORD` 和随机 `JWT_SECRET`。`.env` 与 `data/`（SQLite 文件）均被 gitignore，不会进仓库。
- 登录账号为 `ADMIN_USERNAME`（默认 `admin`），密码为首次建库时 `.env` 中的 `ADMIN_INITIAL_PASSWORD`；密码只在首次建库写入库中，之后改 `.env` 不会更新已存在用户。
- 自动化测试（`npm test`）在测试文件内部直接设置 `process.env`，无需 `.env`。
