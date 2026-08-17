# 富渔达数字化管理系统

四川富渔达粮油有限公司轻量生产经营闭环系统。本仓库已从文档蓝图起步，建立可运行的前后端、数据库迁移、种子数据、业务联动、AI 本地工具和项目文档骨架。

## 本地启动

1. 安装依赖：`npm install`
2. 复制环境变量：`cp .env.example .env`
3. 在 `.env` 中设置 `ADMIN_INITIAL_PASSWORD` 和 `JWT_SECRET`
4. 启动：`npm run dev`
5. 前端访问：`http://localhost:5173`
6. API 健康检查：`http://localhost:4100/api/health`

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 同时启动 API 和 Web |
| `npm run typecheck` | TypeScript 静态检查 |
| `npm test` | API 核心业务测试 |
| `npm run build` | 生产构建 |
| `npm run audit` | 数据一致性审计 |
| `npm run reset:demo-data` | 重置本地轻量演示数据 |

## 服务器部署准备

1. 上传代码前不要包含本地 `.env`、`data/`、`node_modules/`、`dist/`，Docker 构建已通过 `.dockerignore` 排除。
2. 服务器环境变量参考 `.env.production.example`，必须设置强随机 `JWT_SECRET` 和首次初始化用的 `ADMIN_INITIAL_PASSWORD`。
3. 构建或容器启动后，访问 `http://服务器:4100/api/health` 检查 API，访问 `http://服务器:4100/` 检查前端页面。
4. 首次上线前执行 `npm run audit`，确认数据一致性错误 0。

### Render 部署

仓库已提供 `render.yaml`。在 Render 创建 Blueprint 或 Web Service 后，必须在 Environment 填写 `ADMIN_INITIAL_PASSWORD`；`JWT_SECRET` 可由 Blueprint 自动生成。SQLite 生产文件默认放在 `/var/data/fuyuda.sqlite`，需要绑定持久磁盘，避免重启后数据丢失。

如果 Render 使用旧缓存后出现 `better-sqlite3` 的 Node 版本不匹配错误，重新部署时选择清理构建缓存，或确认构建命令包含 `npm rebuild better-sqlite3`。项目已在 `postinstall` 和 `prestart` 中增加兜底重编译。

后续推送版本默认只更新代码、界面和静态资源，不提交或覆盖用户数据。生产数据保存在 Render 持久磁盘 `/var/data/fuyuda.sqlite`，不在 Git 仓库内；上线新版本前不要运行 `npm run reset:demo-data`，也不要把 `DATABASE_URL` 改到临时构建目录。

## 初始账号

账号名由 `ADMIN_USERNAME` 配置，默认 `admin`。初始密码必须通过 `ADMIN_INITIAL_PASSWORD` 配置，不在代码或文档中写入真实密码。首次种子初始化会对密码加盐哈希保存。

## 文档入口

- Agent 接续入口：`AGENTS.md`
- 文档总索引：`docs/README.md`
- 需求规格：`docs/01-project/需求规格说明书.md`
- 数据模型：`docs/03-data/数据模型.md`
- API 索引：`docs/05-api/API索引.md`
- AI 边界：`docs/06-ai/AI工具列表与安全边界.md`
- 测试计划与记录：`docs/08-testing/`
- 运维部署：`docs/09-operations/运行维护与备份恢复.md`
- 跨系统参考：`docs/跨系统维护/`
