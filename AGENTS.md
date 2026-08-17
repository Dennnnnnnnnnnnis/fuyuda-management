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
