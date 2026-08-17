# AI 工具列表与安全边界

AI 助手采用“本地受控工具先取数，外部模型可选组织回答”的架构。当前 `/api/ai/query` 已先由后端根据用户问题选择本地工具、读取 SQLite 业务数据并返回结构化 `tools`、`references` 和中文 `answer`；外部模型接入后只能读取这些受控结果组织语言，不能直接访问数据库或写业务表。

## 已实现工具

| 工具编码 | 工具名称 | 业务理解 | 读取数据 |
| --- | --- | --- | --- |
| `system_overview_analysis` | 系统总览分析 | 看采购、销售、生产、库存流水的当前规模和待办入口 | 采购订单、销售订单、生产计划、库存流水 |
| `inventory_balance_summary` | 库存余额 | 原材料/成品库存看“当前剩余”，必须按物料汇总，不把领料/出库流水作为负数库存行展示 | `materials`、`categories`、`units`、`inventory_ledger` |
| `inventory_warning_summary` | 库存预警 | 用物料余额对比物料档案的预警数量，提示低于或等于预警值的物料 | `materials.warning_qty`、库存余额汇总 |
| `trend_summary` | 趋势分析 | 库存台账用于看趋势；按日期、流水类型和物料类型聚合，采购入库/生产入库为增加，生产领料/销售出库为消耗 | `inventory_ledger.flow_date`、`flow_type`、`direction`、`base_qty` |
| `purchase_summary` | 采购统计 | 采购订单要看供应商、到货状态、付款状态、待入库基础数量和未付款金额 | `purchase_orders`、`purchase_items`、`goods_receipts`、`purchase_payments` |
| `sales_summary` | 销售统计 | 销售订单要看客户、产品、订单数量、单价、生产安排、交付状态、收款状态和未收款金额 | `sales_orders`、`sales_items`、`delivery_orders`、`sales_receipts` |
| `production_summary` | 生产统计 | 生产计划关联产品和计划数量，关联销售订单时要识别订单数量、已安排、已生产和待安排 | `production_tasks`、`production_batches`、`sales_items` |
| `finance_summary` | 资金统计 | 区分采购应付/已付/未付和销售应收/已收/未收 | 订单金额、付款记录、收款记录 |
| `lookup_document` | 单据定位 | 识别 `PO/GRN/PAY/SO/MO/PB/DO/REC/STK-YYYYMMDD-序号` 单据号并定位来源记录 | 各业务单据表和库存流水 |
| `data_consistency_audit` | 数据一致性审计 | 检查负库存、孤立流水、收付款超额和上下游断链 | 后端 `runConsistency()` |

## API agent 返回结构

`POST /api/ai/query` 返回：

- `answer`：基于本地工具结果生成的中文摘要。
- `tools`：本次实际调用的本地工具结果，每项包含 `code`、`tool`、`summary`、`rows` 和可选 `meta`。
- `references`：把本次工具读取到的结构化明细展开，便于前端或后续 agent 继续处理。
- `tool_catalog`：工具目录，告诉外部 API agent 当前能查什么、去哪儿找数据、用什么业务口径。
- `draft`：仅在用户请求采购/销售草稿时返回草稿结构；仍需用户到正式表单确认保存。

## 查询规划口径

- 用户问“库存、存量、原材料、成品、预警”时，优先调用 `inventory_balance_summary`；问“预警、不足、缺料”时追加 `inventory_warning_summary`。
- 用户问“趋势、走势、变化、按日、按月、本月、今年、用量、产量、消耗”时调用 `trend_summary`。
- 用户问“采购、供应商、到货、入库、付款、未付、应付”时调用 `purchase_summary`。
- 用户问“销售、客户、交付、出库、收款、未收、应收”时调用 `sales_summary`。
- 用户问“生产、批次、计划、领料、投入、产出、毛油、菜籽油”时调用 `production_summary`。
- 用户问某张订单“还要生产多少、还要交付多少、还要收/付多少”时，优先使用订单列表接口返回的余额/数量摘要字段，而不是让外部模型自行推算。
- 用户问“资金、财务、金额、应收、应付”时调用 `finance_summary`。
- 用户输入单据号时调用 `lookup_document`；用户问“一致性、审计、检查、异常、负库存、断链”时调用 `data_consistency_audit`。

## 边界

- AI 不直接写入订单、库存、付款或收款。
- AI 不读取文件系统、不执行 SQL、不绕过 API。
- 外部模型后续接入时只能读取 `tools` 和 `references` 的受控摘要来组织回答，不能直接连接 SQLite、执行 SQL、调用写接口或改业务状态。
- 本地工具结果与 AI 问答都会写入审计；外部模型不可替代后端一致性校验和事务逻辑。
# AI 配置与上下文补充（2026-08-17）

- 用户可在 AI 助手设置中选择 DeepSeek、通义千问、智谱、月之暗面、火山引擎或自定义 OpenAI 兼容接口，并保存接口地址、模型和本地密钥。
- “测试联网”仅访问所配置服务的 `/models` 连通性端点，不携带业务数据或对话内容。
- 对话记录按登录账户持久化；界面展示 80 条上下文容量进度，达到阈值时提示用户重置。默认业务问答仍由本地受控工具完成。
- DeepSeek、通义千问、智谱、月之暗面和火山引擎在界面中预置兼容接口地址与默认模型；用户选择服务商后只填写 API 密钥。仅“自定义兼容接口”需要手动填写地址和模型。
- 联网测试改为向所选模型的 `/chat/completions` 发送最小化 `ping` 请求，以验证密钥、地址和模型组合，而不是只检查网络可达性。
