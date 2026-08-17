# API 索引

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 健康检查 |
| `POST` | `/api/auth/login` | 登录 |
| `POST` | `/api/auth/logout` | 退出 |
| `GET` | `/api/bootstrap` | 基础资料一次性读取 |
| `GET/POST/PUT/DELETE` | `/api/categories` | 类别 |
| `GET/POST/PUT/DELETE` | `/api/units` | 单位 |
| `GET/POST/PUT/DELETE` | `/api/materials` | 物料 |
| `GET/POST/PUT/DELETE` | `/api/partners` | 客户和供应商 |
| `GET/POST/PUT/DELETE` | `/api/unit-conversions` | 单位换算关系，删除会移除正反向关系 |
| `GET/POST/PUT/DELETE` | `/api/purchase-orders` | 采购订单；无入库/付款时可删除，已有后续业务时阻止 |
| `GET/POST/PUT/DELETE` | `/api/goods-receipts` | 到货入库并写库存；编辑/删除会回滚流水并重算采购状态 |
| `GET/POST/PUT/DELETE` | `/api/purchase-payments` | 采购付款；编辑/删除会重算采购付款状态 |
| `GET/POST/PUT/DELETE` | `/api/sales-orders` | 销售订单；无生产/交付/收款时可删除，已有后续业务时阻止 |
| `GET/POST/PUT/DELETE` | `/api/production-tasks` | 生产任务；无批次时可删除，已有批次时禁止直接编辑或删除 |
| `GET/POST/PUT/DELETE` | `/api/production-batches` | 生产过账并写库存；删除回滚原料出库与成品入库流水 |
| `GET/POST/PUT/DELETE` | `/api/delivery-orders` | 销售出库并扣库存；编辑/删除会重算销售交付状态 |
| `GET/POST/PUT/DELETE` | `/api/sales-receipts` | 销售收款；编辑/删除会重算销售收款状态 |
| `GET` | `/api/inventory` | 库存汇总 |
| `GET` | `/api/inventory-ledger` | 库存流水明细，库存汇总页通过来源单据维护 |
| `GET` | `/api/dashboard` | 看板指标 |
| `GET` | `/api/consistency` | 数据一致性审计 |
| `POST` | `/api/ai/query` | AI 本地受控工具查询；返回 `answer`、`tools`、`references`、`tool_catalog` 和可选 `draft` |
| `POST` | `/api/import/preview` | Excel 预览 |
| `POST` | `/api/import/commit` | 导入提交 |
| `GET` | `/api/export/:entity.csv` | CSV 导出 |
