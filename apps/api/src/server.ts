import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import Database from "better-sqlite3";
import Decimal from "decimal.js";
import multer from "multer";
import ExcelJS from "exceljs";

type Db = Database.Database;
type Row = Record<string, unknown>;

const root = process.cwd();
const port = Number(process.env.PORT ?? 4100);
const dbFile = (process.env.DATABASE_URL ?? "file:./data/fuyuda.sqlite").replace("file:", "");
const dbPath = path.isAbsolute(dbFile) ? dbFile : path.join(root, dbFile);
const jwtSecret = process.env.JWT_SECRET ?? "dev-only-change-me";
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

function now() {
  return new Date().toISOString();
}

function id(prefix: string) {
  return `${prefix}_${crypto.randomUUID()}`;
}

function masterCode(prefix: string) {
  return `${prefix}-${Date.now()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
}

function d(value: unknown) {
  return new Decimal(String(value ?? 0));
}

function requirePositive(value: unknown, label: string) {
  const number = d(value);
  if (!number.isFinite() || !number.gt(0)) throw new Error(`${label}必须是大于 0 的数字`);
  return number;
}

function requireNonNegative(value: unknown, label: string) {
  const number = d(value);
  if (!number.isFinite() || number.lt(0)) throw new Error(`${label}不能为负数`);
  return number;
}

function todayCompact() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const value = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${value.year}${value.month}${value.day}`;
}

function openDb() {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma("foreign_keys = ON");
  migrate(db);
  seed(db);
  return db;
}

function migrate(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      result TEXT NOT NULL,
      detail TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS units (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      symbol TEXT UNIQUE NOT NULL,
      unit_group TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS materials (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category_id TEXT NOT NULL REFERENCES categories(id),
      spec TEXT,
      base_unit_id TEXT NOT NULL REFERENCES units(id),
      warning_qty TEXT NOT NULL DEFAULT '0',
      enabled INTEGER NOT NULL DEFAULT 1,
      remark TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS unit_conversions (
      id TEXT PRIMARY KEY,
      material_id TEXT REFERENCES materials(id),
      from_unit_id TEXT NOT NULL REFERENCES units(id),
      to_unit_id TEXT NOT NULL REFERENCES units(id),
      factor TEXT NOT NULL,
      precision INTEGER NOT NULL DEFAULT 3,
      enabled INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS partners (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK(type IN ('supplier','customer')),
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      contact TEXT,
      phone TEXT,
      address TEXT,
      category_note TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      remark TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY,
      order_no TEXT UNIQUE NOT NULL,
      source_type TEXT NOT NULL,
      sales_order_id TEXT,
      supplier_id TEXT NOT NULL REFERENCES partners(id),
      order_date TEXT NOT NULL,
      expected_date TEXT,
      status TEXT NOT NULL,
      arrival_status TEXT NOT NULL,
      payment_status TEXT NOT NULL,
      total_amount TEXT NOT NULL DEFAULT '0',
      remark TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS purchase_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      material_id TEXT NOT NULL REFERENCES materials(id),
      qty TEXT NOT NULL,
      unit_id TEXT NOT NULL REFERENCES units(id),
      base_qty TEXT NOT NULL,
      price TEXT NOT NULL,
      amount TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS goods_receipts (
      id TEXT PRIMARY KEY,
      receipt_no TEXT UNIQUE NOT NULL,
      purchase_order_id TEXT REFERENCES purchase_orders(id),
      supplier_id TEXT REFERENCES partners(id),
      material_id TEXT NOT NULL REFERENCES materials(id),
      batch_no TEXT NOT NULL,
      qty TEXT NOT NULL,
      unit_id TEXT NOT NULL REFERENCES units(id),
      base_qty TEXT NOT NULL,
      receipt_date TEXT NOT NULL,
      source_type TEXT NOT NULL,
      remark TEXT,
      voided INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS purchase_payments (
      id TEXT PRIMARY KEY,
      payment_no TEXT UNIQUE NOT NULL,
      purchase_order_id TEXT NOT NULL REFERENCES purchase_orders(id),
      amount TEXT NOT NULL,
      paid_date TEXT NOT NULL,
      method TEXT,
      reference_no TEXT,
      remark TEXT,
      voided INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sales_orders (
      id TEXT PRIMARY KEY,
      order_no TEXT UNIQUE NOT NULL,
      customer_id TEXT NOT NULL REFERENCES partners(id),
      order_date TEXT NOT NULL,
      expected_date TEXT,
      status TEXT NOT NULL,
      production_status TEXT NOT NULL,
      delivery_status TEXT NOT NULL,
      receipt_status TEXT NOT NULL,
      total_amount TEXT NOT NULL DEFAULT '0',
      remark TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sales_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
      material_id TEXT NOT NULL REFERENCES materials(id),
      qty TEXT NOT NULL,
      unit_id TEXT NOT NULL REFERENCES units(id),
      base_qty TEXT NOT NULL,
      price TEXT NOT NULL,
      amount TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS production_tasks (
      id TEXT PRIMARY KEY,
      task_no TEXT UNIQUE NOT NULL,
      sales_order_id TEXT,
      production_type TEXT NOT NULL,
      product_id TEXT NOT NULL REFERENCES materials(id),
      plan_qty TEXT NOT NULL,
      unit_id TEXT NOT NULL REFERENCES units(id),
      base_plan_qty TEXT NOT NULL,
      plan_date TEXT NOT NULL,
      status TEXT NOT NULL,
      remark TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS production_batches (
      id TEXT PRIMARY KEY,
      batch_no TEXT UNIQUE NOT NULL,
      task_id TEXT NOT NULL REFERENCES production_tasks(id),
      production_date TEXT NOT NULL,
      inputs_json TEXT NOT NULL,
      outputs_json TEXT NOT NULL,
      loss_note TEXT,
      voided INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS delivery_orders (
      id TEXT PRIMARY KEY,
      delivery_no TEXT UNIQUE NOT NULL,
      sales_order_id TEXT NOT NULL REFERENCES sales_orders(id),
      material_id TEXT NOT NULL REFERENCES materials(id),
      batch_no TEXT NOT NULL,
      qty TEXT NOT NULL,
      unit_id TEXT NOT NULL REFERENCES units(id),
      base_qty TEXT NOT NULL,
      delivery_date TEXT NOT NULL,
      voided INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sales_receipts (
      id TEXT PRIMARY KEY,
      receipt_no TEXT UNIQUE NOT NULL,
      sales_order_id TEXT NOT NULL REFERENCES sales_orders(id),
      amount TEXT NOT NULL,
      received_date TEXT NOT NULL,
      method TEXT,
      reference_no TEXT,
      remark TEXT,
      voided INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS inventory_ledger (
      id TEXT PRIMARY KEY,
      flow_no TEXT UNIQUE NOT NULL,
      flow_type TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      material_id TEXT NOT NULL REFERENCES materials(id),
      batch_no TEXT NOT NULL,
      direction TEXT NOT NULL CHECK(direction IN ('in','out')),
      qty TEXT NOT NULL,
      unit_id TEXT NOT NULL REFERENCES units(id),
      base_qty TEXT NOT NULL,
      flow_date TEXT NOT NULL,
      remark TEXT,
      voided INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS import_batches (
      id TEXT PRIMARY KEY,
      file_name TEXT NOT NULL,
      file_hash TEXT NOT NULL,
      target_module TEXT NOT NULL,
      status TEXT NOT NULL,
      result_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(file_hash, target_module)
    );
    CREATE TABLE IF NOT EXISTS ai_settings (
      username TEXT PRIMARY KEY,
      provider TEXT NOT NULL DEFAULT '自定义兼容接口',
      base_url TEXT NOT NULL DEFAULT '',
      api_key TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ai_chat_messages (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL REFERENCES users(username),
      role TEXT NOT NULL CHECK(role IN ('user','assistant')),
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  // Kept separate so deployments created before the planning-input field migrate safely.
  try { db.exec("ALTER TABLE production_tasks ADD COLUMN planned_inputs_json TEXT NOT NULL DEFAULT '[]'"); } catch { /* column already exists */ }
}

function audit(db: Db, actor: string, action: string, entityType: string, entityId: string | null, result = "success", detail?: unknown) {
  db.prepare("INSERT INTO audit_logs VALUES (@id,@actor,@action,@entity_type,@entity_id,@result,@detail,@created_at)").run({
    id: id("aud"),
    actor,
    action,
    entity_type: entityType,
    entity_id: entityId,
    result,
    detail: detail ? JSON.stringify(detail) : null,
    created_at: now()
  });
}

function seed(db: Db) {
  const adminName = process.env.ADMIN_USERNAME ?? "admin";
  if (!db.prepare("SELECT id FROM users WHERE username=?").get(adminName)) {
    const initialPassword = process.env.ADMIN_INITIAL_PASSWORD;
    if (!initialPassword) {
      throw new Error("首次初始化必须设置 ADMIN_INITIAL_PASSWORD。Render 部署时请在 Environment 中填写该变量；这是管理员初始密码，只在首次建库时使用。");
    }
    db.prepare("INSERT INTO users VALUES (?,?,?,?,?,?)").run(id("usr"), adminName, bcrypt.hashSync(initialPassword, 12), 0, null, now());
  }
  const coreCategories = [
    ["RAW", "原材料", "采购、生产投入和原料库存监管使用", 1],
    ["WIP", "半成品", "过程品或待进一步加工物料", 2],
    ["FIN", "成品", "销售交付和成品库存监管使用", 3]
  ] as const;
  for (const [code, name, description, sortOrder] of coreCategories) {
    const existing = db.prepare("SELECT id FROM categories WHERE code=?").get(code) as { id: string } | undefined;
    if (existing) db.prepare("UPDATE categories SET name=?, description=?, enabled=1, sort_order=?, updated_at=? WHERE id=?").run(name, description, sortOrder, now(), existing.id);
    else db.prepare("INSERT INTO categories VALUES (?,?,?,?,?,?,?,?)").run(id("cat"), code, name, description, 1, sortOrder, now(), now());
  }
  if (!db.prepare("SELECT id FROM units WHERE symbol='kg'").get()) db.prepare("INSERT INTO units VALUES (?,?,?,?,?,?,?)").run(id("unit"), "公斤", "kg", "重量", 1, now(), now());
  if (!db.prepare("SELECT id FROM units WHERE symbol='t'").get()) db.prepare("INSERT INTO units VALUES (?,?,?,?,?,?,?)").run(id("unit"), "吨", "t", "重量", 1, now(), now());
  if (!db.prepare("SELECT id FROM units WHERE symbol='L'").get()) db.prepare("INSERT INTO units VALUES (?,?,?,?,?,?,?)").run(id("unit"), "升", "L", "容量", 1, now(), now());
  const raw = (db.prepare("SELECT id FROM categories WHERE code='RAW'").get() as { id: string }).id;
  const product = (db.prepare("SELECT id FROM categories WHERE code='FIN'").get() as { id: string }).id;
  const kg = (db.prepare("SELECT id FROM units WHERE symbol='kg'").get() as { id: string }).id;
  const ton = (db.prepare("SELECT id FROM units WHERE symbol='t'").get() as { id: string }).id;
  const liter = (db.prepare("SELECT id FROM units WHERE symbol='L'").get() as { id: string }).id;
  if (!db.prepare("SELECT id FROM materials WHERE code='RAW-RAPESEED'").get()) db.prepare("INSERT INTO materials VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(id("mat"), "RAW-RAPESEED", "油菜籽", raw, "散装原料", kg, "500", 1, "演示原材料", now(), now());
  if (!db.prepare("SELECT id FROM materials WHERE code='FIN-RAPESEED-OIL'").get()) db.prepare("INSERT INTO materials VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(id("mat"), "FIN-RAPESEED-OIL", "菜籽油", product, "桶装/散装成品", liter, "100", 1, "演示成品", now(), now());
  if (!db.prepare("SELECT id FROM unit_conversions WHERE from_unit_id=? AND to_unit_id=? AND material_id IS NULL").get(ton, kg)) db.prepare("INSERT INTO unit_conversions VALUES (?,?,?,?,?,?,?)").run(id("conv"), null, ton, kg, "1000", 3, 1);
  if (!db.prepare("SELECT id FROM partners WHERE code='SUP-DEMO-001'").get()) db.prepare("INSERT INTO partners VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(id("par"), "supplier", "SUP-DEMO-001", "本地油菜籽供应商", "张经理", "13800000000", "本地", "原材料", 1, "演示供应商", now(), now());
  if (!db.prepare("SELECT id FROM partners WHERE code='CUS-DEMO-001'").get()) db.prepare("INSERT INTO partners VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(id("par"), "customer", "CUS-DEMO-001", "社区团购客户", "李经理", "13900000000", "本地", null, 1, "演示客户", now(), now());
  audit(db, "system", "seed", "database", null, "success", "created demo master data");
}

function nextNo(db: Db, table: string, column: string, prefix: string) {
  const date = todayCompact();
  const like = `${prefix}-${date}-%`;
  const rows = db.prepare(`SELECT ${column} AS no FROM ${table} WHERE ${column} LIKE ?`).all(like) as { no: string }[];
  const max = rows.reduce((m, r) => Math.max(m, Number(r.no.split("-").pop() ?? 0)), 0);
  return `${prefix}-${date}-${String(max + 1).padStart(3, "0")}`;
}

function convert(db: Db, materialId: string, qty: unknown, unitId: string) {
  requirePositive(qty, "数量");
  const material = db.prepare("SELECT base_unit_id FROM materials WHERE id=?").get(materialId) as { base_unit_id: string } | undefined;
  if (!material) throw new Error("物料不存在");
  if (material.base_unit_id === unitId) return d(qty).toFixed(3);
  const row = db
    .prepare("SELECT factor FROM unit_conversions WHERE enabled=1 AND from_unit_id=? AND to_unit_id=? AND (material_id=? OR material_id IS NULL) ORDER BY material_id IS NULL ASC LIMIT 1")
    .get(unitId, material.base_unit_id, materialId) as { factor: string } | undefined;
  if (!row) return d(qty).toFixed(3);
  return d(qty).mul(row.factor).toFixed(3);
}

function ledgerBalance(db: Db, materialId: string, batchNo?: string) {
  const rows = db
    .prepare(`SELECT direction, base_qty FROM inventory_ledger WHERE voided=0 AND material_id=? ${batchNo ? "AND batch_no=?" : ""}`)
    .all(...(batchNo ? [materialId, batchNo] : [materialId])) as { direction: string; base_qty: string }[];
  return rows.reduce((sum, r) => (r.direction === "in" ? sum.plus(r.base_qty) : sum.minus(r.base_qty)), new Decimal(0));
}

function materialJsonSummary(db: Db, jsonText: unknown) {
  let items: Row[] = [];
  try { items = JSON.parse(String(jsonText ?? "[]")); } catch { items = []; }
  return items.map((item) => {
    const material = db.prepare("SELECT name FROM materials WHERE id=?").get(item.material_id) as { name: string } | undefined;
    const unit = db.prepare("SELECT name, symbol FROM units WHERE id=?").get(item.unit_id) as { name: string; symbol: string } | undefined;
    const typeText = item.output_type ? `${item.output_type} ` : "";
    return `${typeText}${material?.name ?? item.material_id ?? "-"} ${item.qty ?? 0} ${unit?.name ?? unit?.symbol ?? item.unit_id ?? ""}`.trim();
  }).join("；");
}

function recalcPurchase(db: Db, orderId: string) {
  const itemTotal = (db.prepare("SELECT COALESCE(SUM(CAST(amount AS REAL)),0) AS v FROM purchase_items WHERE order_id=?").get(orderId) as { v: number }).v;
  const ordered = (db.prepare("SELECT COALESCE(SUM(CAST(base_qty AS REAL)),0) AS v FROM purchase_items WHERE order_id=?").get(orderId) as { v: number }).v;
  const arrived = (db.prepare("SELECT COALESCE(SUM(CAST(base_qty AS REAL)),0) AS v FROM goods_receipts WHERE voided=0 AND purchase_order_id=?").get(orderId) as { v: number }).v;
  const paid = (db.prepare("SELECT COALESCE(SUM(CAST(amount AS REAL)),0) AS v FROM purchase_payments WHERE voided=0 AND purchase_order_id=?").get(orderId) as { v: number }).v;
  const arrivalStatus = arrived <= 0 ? "未到货" : d(arrived).lt(ordered) ? "部分到货" : "全部到货";
  const paymentStatus = paid <= 0 ? "未付款" : d(paid).lt(itemTotal) ? "部分付款" : "已付款";
  const status = arrivalStatus === "全部到货" && paymentStatus === "已付款" ? "已完成" : "已确认";
  db.prepare("UPDATE purchase_orders SET total_amount=?, arrival_status=?, payment_status=?, status=?, updated_at=? WHERE id=?").run(d(itemTotal).toFixed(2), arrivalStatus, paymentStatus, status, now(), orderId);
}

function recalcSale(db: Db, orderId: string) {
  const total = (db.prepare("SELECT COALESCE(SUM(CAST(amount AS REAL)),0) AS v FROM sales_items WHERE order_id=?").get(orderId) as { v: number }).v;
  const ordered = (db.prepare("SELECT COALESCE(SUM(CAST(base_qty AS REAL)),0) AS v FROM sales_items WHERE order_id=?").get(orderId) as { v: number }).v;
  const delivered = (db.prepare("SELECT COALESCE(SUM(CAST(base_qty AS REAL)),0) AS v FROM delivery_orders WHERE voided=0 AND sales_order_id=?").get(orderId) as { v: number }).v;
  const received = (db.prepare("SELECT COALESCE(SUM(CAST(amount AS REAL)),0) AS v FROM sales_receipts WHERE voided=0 AND sales_order_id=?").get(orderId) as { v: number }).v;
  const deliveryStatus = delivered <= 0 ? "未发货" : d(delivered).lt(ordered) ? "部分发货" : "全部发货";
  const receiptStatus = received <= 0 ? "未收款" : d(received).lt(total) ? "部分收款" : "已收款";
  const productionStatus = ((db.prepare("SELECT COUNT(*) AS c FROM production_tasks WHERE sales_order_id=? AND status!='已取消'").get(orderId) as { c: number }).c > 0) ? "已安排" : "未安排";
  const status = deliveryStatus === "全部发货" && receiptStatus === "已收款" ? "已完成" : "已确认";
  db.prepare("UPDATE sales_orders SET total_amount=?, production_status=?, delivery_status=?, receipt_status=?, status=?, updated_at=? WHERE id=?").run(d(total).toFixed(2), productionStatus, deliveryStatus, receiptStatus, status, now(), orderId);
}

function recalcTask(db: Db, taskId: string) {
  const activeBatches = (db.prepare("SELECT COUNT(*) AS c FROM production_batches WHERE task_id=? AND voided=0").get(taskId) as { c: number }).c;
  const task = db.prepare("SELECT sales_order_id, status FROM production_tasks WHERE id=?").get(taskId) as { sales_order_id?: string; status: string } | undefined;
  if (!task || task.status === "已取消") return;
  db.prepare("UPDATE production_tasks SET status=?, updated_at=? WHERE id=?").run(activeBatches > 0 ? "已完成" : "进行中", now(), taskId);
  if (task.sales_order_id) recalcSale(db, task.sales_order_id);
}

const aiToolCatalog = [
  { code: "system_overview_analysis", name: "系统总览分析", scope: "采购、库存、生产、销售、资金和台账关键指标" },
  { code: "inventory_balance_summary", name: "库存余额", scope: "按物料汇总当前剩余库存；不把出库流水当负数库存行" },
  { code: "inventory_warning_summary", name: "库存预警", scope: "按物料余额对比物料档案预警数量" },
  { code: "trend_summary", name: "趋势分析", scope: "按日期、流水类型、物料类型统计采购入库、生产领料、产出和销售出库" },
  { code: "purchase_summary", name: "采购统计", scope: "采购订单、到货、待入库、付款和未付款" },
  { code: "sales_summary", name: "销售统计", scope: "销售订单、生产安排、交付、收款和未收款" },
  { code: "production_summary", name: "生产统计", scope: "生产计划、生产批次、投入和产出" },
  { code: "finance_summary", name: "资金统计", scope: "采购应付/已付/未付，销售应收/已收/未收" },
  { code: "lookup_document", name: "单据定位", scope: "按 PO/GRN/PAY/SO/MO/PB/DO/REC/STK 编号查找业务记录" },
  { code: "data_consistency_audit", name: "一致性审计", scope: "负库存、孤立流水、收付款超额和状态断链" }
];

function money(value: unknown) {
  return Number(value ?? 0).toFixed(2);
}

function detectDocNos(text: string) {
  return Array.from(new Set(text.match(/\b(?:PO|GRN|PAY|SO|MO|PB|DO|REC|STK)-\d{8}-\d{3}\b/g) ?? []));
}

function aiToolResult(code: string, summary: string, rows: unknown, meta: Row = {}) {
  return { code, tool: aiToolCatalog.find((tool) => tool.code === code)?.name ?? code, summary, rows, meta };
}

function runLocalAiTools(db: Db, text: string) {
  const q = text.trim();
  const wantsAll = /全部|所有|整体|总览|分析|经营|看板|概览|情况/.test(q);
  const wantsInventory = wantsAll || /库存|存量|余额|预警|物料|原材料|成品|半成品/.test(q);
  const wantsTrend = wantsAll || /趋势|走势|变化|按日|按月|本月|今年|用量|产量|消耗/.test(q);
  const wantsPurchase = wantsAll || /采购|供应商|到货|入库|付款|未付|应付/.test(q);
  const wantsSales = wantsAll || /销售|客户|交付|出库|收款|未收|应收/.test(q);
  const wantsProduction = wantsAll || /生产|批次|计划|领料|投入|产出|毛油|菜籽油/.test(q);
  const wantsFinance = wantsAll || /资金|财务|金额|付款|收款|应付|应收|未付|未收/.test(q);
  const wantsConsistency = /一致性|审计|检查|异常|错误|负库存|断链/.test(q);
  const results: ReturnType<typeof aiToolResult>[] = [];

  if (wantsAll) {
    const row = db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM purchase_orders WHERE status!='已取消') AS purchases,
        (SELECT COUNT(*) FROM sales_orders WHERE status!='已取消') AS sales,
        (SELECT COUNT(*) FROM production_tasks WHERE status!='已取消') AS production_tasks,
        (SELECT COUNT(*) FROM inventory_ledger WHERE voided=0) AS ledger_rows
    `).get() as Row;
    results.push(aiToolResult("system_overview_analysis", `当前有效采购 ${row.purchases} 笔、销售 ${row.sales} 笔、生产计划 ${row.production_tasks} 条、库存流水 ${row.ledger_rows} 条。`, row));
  }

  if (wantsInventory) {
    const rows = db.prepare(`
      SELECT m.name AS material_name, c.name AS category_name, u.symbol AS unit,
        ROUND(COALESCE(SUM(CASE WHEN l.direction='in' THEN CAST(l.base_qty AS REAL) ELSE -CAST(l.base_qty AS REAL) END),0),3) AS balance,
        CAST(m.warning_qty AS REAL) AS warning_qty
      FROM materials m
      JOIN categories c ON c.id=m.category_id
      JOIN units u ON u.id=m.base_unit_id
      LEFT JOIN inventory_ledger l ON l.material_id=m.id AND l.voided=0
      WHERE m.enabled=1
      GROUP BY m.id
      ORDER BY c.sort_order, m.name
    `).all() as Row[];
    const warningRows = rows.filter((row) => Number(row.balance ?? 0) <= Number(row.warning_qty ?? 0));
    results.push(aiToolResult("inventory_balance_summary", `按物料汇总库存余额，共 ${rows.length} 个启用物料；其中 ${warningRows.length} 个达到预警口径。`, rows, { business_rule: "库存余额=有效入库流水-有效出库流水，按物料汇总展示。" }));
    if (/预警|不足|缺|低/.test(q)) results.push(aiToolResult("inventory_warning_summary", warningRows.length ? `发现 ${warningRows.length} 个物料低于或等于预警值。` : "当前没有物料低于或等于预警值。", warningRows));
  }

  if (wantsTrend) {
    const rows = db.prepare(`
      SELECT l.flow_date, l.flow_type, c.name AS category_name,
        ROUND(SUM(CASE WHEN l.direction='in' THEN CAST(l.base_qty AS REAL) ELSE -CAST(l.base_qty AS REAL) END),3) AS net_qty,
        ROUND(SUM(CAST(l.base_qty AS REAL)),3) AS movement_qty,
        COUNT(*) AS records
      FROM inventory_ledger l
      JOIN materials m ON m.id=l.material_id
      JOIN categories c ON c.id=m.category_id
      WHERE l.voided=0
      GROUP BY l.flow_date, l.flow_type, c.name
      ORDER BY l.flow_date DESC, l.flow_type
      LIMIT 80
    `).all() as Row[];
    results.push(aiToolResult("trend_summary", `按日期、流水类型和物料类型汇总 ${rows.length} 个趋势桶；net_qty 为净变化，movement_qty 为发生量。`, rows));
  }

  if (wantsPurchase) {
    const rows = db.prepare(`
      SELECT po.order_no, p.name AS supplier_name, po.order_date, po.arrival_status, po.payment_status,
        CAST(po.total_amount AS REAL) AS total_amount,
        COALESCE((SELECT SUM(CAST(amount AS REAL)) FROM purchase_payments pp WHERE pp.purchase_order_id=po.id AND pp.voided=0),0) AS paid_amount,
        CAST(po.total_amount AS REAL) - COALESCE((SELECT SUM(CAST(amount AS REAL)) FROM purchase_payments pp WHERE pp.purchase_order_id=po.id AND pp.voided=0),0) AS unpaid_amount,
        (SELECT COALESCE(SUM(CAST(base_qty AS REAL)),0) FROM purchase_items pi WHERE pi.order_id=po.id) - (SELECT COALESCE(SUM(CAST(base_qty AS REAL)),0) FROM goods_receipts gr WHERE gr.purchase_order_id=po.id AND gr.voided=0) AS remaining_base_qty
      FROM purchase_orders po
      JOIN partners p ON p.id=po.supplier_id
      WHERE po.status!='已取消'
      ORDER BY po.order_date DESC
      LIMIT 30
    `).all() as Row[];
    const unpaid = rows.reduce((sum, row) => sum + Number(row.unpaid_amount ?? 0), 0);
    const remaining = rows.reduce((sum, row) => sum + Number(row.remaining_base_qty ?? 0), 0);
    results.push(aiToolResult("purchase_summary", `有效采购 ${rows.length} 笔，待入库基础数量 ${remaining.toFixed(3)}，未付款 ${money(unpaid)} 元。`, rows));
  }

  if (wantsSales) {
    const rows = db.prepare(`
      SELECT so.order_no, p.name AS customer_name, so.order_date, so.production_status, so.delivery_status, so.receipt_status,
        CAST(so.total_amount AS REAL) AS total_amount,
        COALESCE((SELECT SUM(CAST(amount AS REAL)) FROM sales_receipts sr WHERE sr.sales_order_id=so.id AND sr.voided=0),0) AS received_amount,
        CAST(so.total_amount AS REAL) - COALESCE((SELECT SUM(CAST(amount AS REAL)) FROM sales_receipts sr WHERE sr.sales_order_id=so.id AND sr.voided=0),0) AS unreceived_amount
      FROM sales_orders so
      JOIN partners p ON p.id=so.customer_id
      WHERE so.status!='已取消'
      ORDER BY so.order_date DESC
      LIMIT 30
    `).all() as Row[];
    const unreceived = rows.reduce((sum, row) => sum + Number(row.unreceived_amount ?? 0), 0);
    results.push(aiToolResult("sales_summary", `有效销售 ${rows.length} 笔，未收款 ${money(unreceived)} 元。`, rows));
  }

  if (wantsProduction) {
    const tasks = db.prepare("SELECT pt.task_no, pt.production_type, m.name AS product_name, pt.plan_qty, u.symbol AS unit, pt.plan_date, pt.status FROM production_tasks pt JOIN materials m ON m.id=pt.product_id JOIN units u ON u.id=pt.unit_id WHERE pt.status!='已取消' ORDER BY pt.plan_date DESC LIMIT 30").all() as Row[];
    const batches = db.prepare("SELECT pb.batch_no, pt.task_no, pb.production_date, pb.loss_note FROM production_batches pb JOIN production_tasks pt ON pt.id=pb.task_id WHERE pb.voided=0 ORDER BY pb.production_date DESC LIMIT 30").all() as Row[];
    results.push(aiToolResult("production_summary", `生产计划 ${tasks.length} 条，有效生产批次 ${batches.length} 条。`, { tasks, batches }));
  }

  if (wantsFinance) {
    const row = db.prepare(`
      SELECT
        (SELECT COALESCE(SUM(CAST(total_amount AS REAL)),0) FROM purchase_orders WHERE status!='已取消') AS purchase_total,
        (SELECT COALESCE(SUM(CAST(amount AS REAL)),0) FROM purchase_payments WHERE voided=0) AS paid_total,
        (SELECT COALESCE(SUM(CAST(total_amount AS REAL)),0) FROM sales_orders WHERE status!='已取消') AS sales_total,
        (SELECT COALESCE(SUM(CAST(amount AS REAL)),0) FROM sales_receipts WHERE voided=0) AS received_total
    `).get() as Row;
    const data = { ...row, unpaid_purchase: Number(row.purchase_total ?? 0) - Number(row.paid_total ?? 0), unreceived_sales: Number(row.sales_total ?? 0) - Number(row.received_total ?? 0) };
    results.push(aiToolResult("finance_summary", `采购应付 ${money(row.purchase_total)} 元，已付 ${money(row.paid_total)} 元；销售应收 ${money(row.sales_total)} 元，已收 ${money(row.received_total)} 元。`, data));
  }

  const docNos = detectDocNos(q);
  if (docNos.length) {
    const found: Row[] = [];
    const lookups: [string, string, string][] = [["purchase_orders", "order_no", "采购订单"], ["goods_receipts", "receipt_no", "到货入库"], ["purchase_payments", "payment_no", "采购付款"], ["sales_orders", "order_no", "销售订单"], ["production_tasks", "task_no", "生产计划"], ["production_batches", "batch_no", "生产批次"], ["delivery_orders", "delivery_no", "销售交付"], ["sales_receipts", "receipt_no", "销售收款"], ["inventory_ledger", "flow_no", "库存流水"]];
    for (const no of docNos) for (const [table, column, entity] of lookups) {
      const row = db.prepare(`SELECT * FROM ${table} WHERE ${column}=? LIMIT 1`).get(no) as Row | undefined;
      if (row) found.push({ entity, ...row });
    }
    results.push(aiToolResult("lookup_document", `识别单据号 ${docNos.join("、")}，命中 ${found.length} 条记录。`, found));
  }

  if (wantsConsistency) {
    const consistency = runConsistency(db);
    results.push(aiToolResult("data_consistency_audit", `一致性审计完成：错误 ${consistency.errors.length} 项，警告 ${consistency.warnings.length} 项。`, consistency));
  }

  if (!results.length) results.push(aiToolResult("system_overview_analysis", "可查询采购、入库、付款、生产、交付、收款、库存余额、库存台账趋势、资金缺口和一致性审计。", { toolCatalog: aiToolCatalog }));
  return results;
}

function buildLocalAiAnswer(text: string, tools: ReturnType<typeof runLocalAiTools>) {
  const lines = tools.map((tool) => `- ${tool.tool}：${tool.summary}`);
  const next = /趋势|按日|按月|本月|今年/.test(text) ? "可以继续指定物料类型、具体物料或日期范围，我会按库存台账继续细分。" : "可以继续按单据号、日期、物料、客户或供应商追问。";
  return ["已按本地受控工具完成查询：", ...lines, next, "AI 只读查询，不会直接新增、编辑、删除或过账业务数据。"].join("\n");
}

function buildApp(db = openDb()) {
  const app = express();
  app.use(cors({ origin: process.env.WEB_ORIGIN ?? true, credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: "2mb" }));

  function requireAuth(req: Request, res: Response, next: NextFunction) {
    try {
      const token = req.cookies.session || req.headers.authorization?.replace("Bearer ", "");
      const payload = jwt.verify(token, jwtSecret) as { username: string; id: string };
      (req as Request & { user: typeof payload }).user = payload;
      next();
    } catch {
      res.status(401).json({ error: "请先登录" });
    }
  }

  function actor(req: Request) {
    return ((req as Request & { user?: { username: string } }).user?.username) ?? "anonymous";
  }

  function countRefs(sql: string, ...params: unknown[]) {
    return Number((db.prepare(sql).get(...params) as { c: number } | undefined)?.c ?? 0);
  }

  function masterReferenceMessage(entity: string, entityId: string) {
    const checks: Record<string, [string, string][]> = {
      units: [
        ["物料档案", "SELECT COUNT(*) AS c FROM materials WHERE base_unit_id=?"],
        ["采购明细", "SELECT COUNT(*) AS c FROM purchase_items WHERE unit_id=?"],
        ["入库记录", "SELECT COUNT(*) AS c FROM goods_receipts WHERE unit_id=?"],
        ["销售明细", "SELECT COUNT(*) AS c FROM sales_items WHERE unit_id=?"],
        ["生产计划", "SELECT COUNT(*) AS c FROM production_tasks WHERE unit_id=?"],
        ["库存流水", "SELECT COUNT(*) AS c FROM inventory_ledger WHERE unit_id=?"],
        ["单位换算", "SELECT COUNT(*) AS c FROM unit_conversions WHERE from_unit_id=? OR to_unit_id=?"]
      ],
      materials: [
        ["采购明细", "SELECT COUNT(*) AS c FROM purchase_items WHERE material_id=?"],
        ["入库记录", "SELECT COUNT(*) AS c FROM goods_receipts WHERE material_id=?"],
        ["销售明细", "SELECT COUNT(*) AS c FROM sales_items WHERE material_id=?"],
        ["生产计划", "SELECT COUNT(*) AS c FROM production_tasks WHERE product_id=?"],
        ["库存流水", "SELECT COUNT(*) AS c FROM inventory_ledger WHERE material_id=?"],
        ["单位换算", "SELECT COUNT(*) AS c FROM unit_conversions WHERE material_id=?"]
      ],
      partners: [
        ["采购订单", "SELECT COUNT(*) AS c FROM purchase_orders WHERE supplier_id=?"],
        ["到货入库", "SELECT COUNT(*) AS c FROM goods_receipts WHERE supplier_id=?"],
        ["销售订单", "SELECT COUNT(*) AS c FROM sales_orders WHERE customer_id=?"]
      ]
    };
    const refs = (checks[entity] ?? [])
      .map(([label, sql]) => ({ label, count: sql.includes(" OR ") ? countRefs(sql, entityId, entityId) : countRefs(sql, entityId) }))
      .filter((item) => item.count > 0);
    if (!refs.length) return "";
    return `已被${refs.map((item) => `${item.label} ${item.count} 条`).join("、")}引用，不能直接删除；请先处理关联业务，或在编辑中改为停用。`;
  }

  function crud(table: string, entity: string, writable: string[]) {
    app.get(`/api/${entity}`, requireAuth, (req, res) => {
      const q = String(req.query.q ?? "").trim();
      const orderBy = entity === "categories" ? "sort_order ASC, name ASC" : "created_at DESC";
      const rows = db.prepare(`SELECT * FROM ${table} ${q ? "WHERE name LIKE @q OR code LIKE @q" : ""} ORDER BY ${orderBy}`).all({ q: `%${q}%` });
      audit(db, actor(req), "query", entity, null);
      res.json(rows);
    });
    app.post(`/api/${entity}`, requireAuth, (req, res) => {
      try {
        const row: Row = { id: id(entity.slice(0, 3)), created_at: now(), updated_at: now(), enabled: 1 };
        // Preserve database/application defaults for fields omitted by concise UI forms.
        for (const key of writable) if (key in req.body) row[key] = req.body[key];
        if (entity === "materials" && "warning_qty" in row) row.warning_qty = requireNonNegative(row.warning_qty, "库存预警值").toString();
        if (writable.includes("code") && !row.code) row.code = masterCode(entity.slice(0, 3).toUpperCase());
        if (entity === "units" && !row.symbol) row.symbol = row.name || masterCode("U");
        const keys = Object.keys(row);
        db.prepare(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map((k) => `@${k}`).join(",")})`).run(row);
        audit(db, actor(req), "create", entity, String(row.id), "success", row);
        res.status(201).json(row);
      } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : "保存失败" });
      }
    });
    app.put(`/api/${entity}/:id`, requireAuth, (req, res) => {
      try {
        const updates: Row = { id: req.params.id, updated_at: now() };
        for (const key of writable) if (key in req.body) updates[key] = req.body[key];
        if (entity === "materials" && "warning_qty" in updates) updates.warning_qty = requireNonNegative(updates.warning_qty, "库存预警值").toString();
        const set = Object.keys(updates).filter((k) => k !== "id").map((k) => `${k}=@${k}`).join(",");
        db.prepare(`UPDATE ${table} SET ${set} WHERE id=@id`).run(updates);
        audit(db, actor(req), "update", entity, req.params.id, "success", updates);
        res.json(db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(req.params.id));
      } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : "保存失败" });
      }
    });
    app.delete(`/api/${entity}/:id`, requireAuth, (req, res) => {
      try {
        const blocked = masterReferenceMessage(entity, req.params.id);
        if (blocked) {
          audit(db, actor(req), "delete_blocked", entity, req.params.id, "failed", { reason: blocked });
          return res.status(409).json({ error: blocked });
        }
        const result = db.prepare(`DELETE FROM ${table} WHERE id=?`).run(req.params.id);
        if (!result.changes) throw new Error("记录不存在或已删除");
        audit(db, actor(req), "delete", entity, req.params.id);
        res.json({ ok: true });
      } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : "删除失败" });
      }
    });
  }

  app.get("/api/health", (_req, res) => res.json({ ok: true, database: dbPath }));
  app.post("/api/auth/login", (req, res) => {
    const user = db.prepare("SELECT * FROM users WHERE username=?").get(req.body.username) as { id: string; username: string; password_hash: string; failed_attempts: number; locked_until?: string } | undefined;
    if (!user || (user.locked_until && new Date(user.locked_until) > new Date()) || !bcrypt.compareSync(String(req.body.password ?? ""), user.password_hash)) {
      if (user) db.prepare("UPDATE users SET failed_attempts=?, locked_until=? WHERE id=?").run(user.failed_attempts + 1, user.failed_attempts >= 4 ? new Date(Date.now() + 10 * 60 * 1000).toISOString() : null, user.id);
      audit(db, String(req.body.username ?? "unknown"), "login", "auth", null, "failed");
      return res.status(401).json({ error: "账号或密码错误" });
    }
    db.prepare("UPDATE users SET failed_attempts=0, locked_until=NULL WHERE id=?").run(user.id);
    const token = jwt.sign({ id: user.id, username: user.username }, jwtSecret, { expiresIn: Number(process.env.SESSION_TTL_SECONDS ?? 28800) });
    audit(db, user.username, "login", "auth", user.id);
    res.cookie("session", token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" }).json({ username: user.username });
  });
  app.post("/api/auth/logout", requireAuth, (req, res) => {
    audit(db, actor(req), "logout", "auth", null);
    res.clearCookie("session").json({ ok: true });
  });
  app.get("/api/auth/me", requireAuth, (req, res) => res.json({ username: actor(req) }));

  app.post("/api/categories/normalize", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      const core = new Set(["RAW", "WIP", "FIN"]);
      const extras = db.prepare(`
        SELECT c.id, c.code, c.name, COUNT(m.id) AS material_count
        FROM categories c
        LEFT JOIN materials m ON m.category_id=c.id
        WHERE c.code NOT IN ('RAW','WIP','FIN')
        GROUP BY c.id
      `).all() as { id: string; code: string; name: string; material_count: number }[];
      const deleted: string[] = [];
      const blocked: { id: string; name: string; material_count: number }[] = [];
      for (const row of extras) {
        if (Number(row.material_count) > 0) blocked.push({ id: row.id, name: row.name, material_count: Number(row.material_count) });
        else {
          db.prepare("DELETE FROM categories WHERE id=?").run(row.id);
          deleted.push(row.name);
        }
      }
      db.prepare("UPDATE categories SET enabled=1, sort_order=CASE code WHEN 'RAW' THEN 1 WHEN 'WIP' THEN 2 WHEN 'FIN' THEN 3 ELSE sort_order END, updated_at=? WHERE code IN ('RAW','WIP','FIN')").run(now());
      const remaining = db.prepare("SELECT code FROM categories").all() as { code: string }[];
      const unexpected = remaining.filter((row) => !core.has(row.code)).map((row) => row.code);
      audit(db, actor(req), "normalize", "categories", null, "success", { deleted, blocked, unexpected });
      return { deleted, blocked, unexpected };
    });
    res.json(tx());
  });

  app.delete("/api/categories/:id", requireAuth, (req, res) => {
    try {
      const row = db.prepare("SELECT id, code, name FROM categories WHERE id=?").get(req.params.id) as { id: string; code: string; name: string } | undefined;
      if (!row) throw new Error("物料类型不存在");
      if (["RAW", "WIP", "FIN"].includes(row.code)) throw new Error("原材料、半成品、成品是系统基础物料类型，不能删除");
      const materialCount = (db.prepare("SELECT COUNT(*) AS c FROM materials WHERE category_id=?").get(row.id) as { c: number }).c;
      if (materialCount > 0) {
        audit(db, actor(req), "delete_blocked", "categories", row.id, "failed", { materialCount });
        return res.status(409).json({ error: `该物料类型已关联 ${materialCount} 个物料档案。请先把这些物料改到原材料、半成品或成品，再删除。`, materialCount });
      }
      db.prepare("DELETE FROM categories WHERE id=?").run(row.id);
      audit(db, actor(req), "delete", "categories", row.id, "success", row);
      res.json({ ok: true, deleted: row.name });
    } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });

  crud("categories", "categories", ["code", "name", "description", "enabled", "sort_order"]);
  crud("units", "units", ["name", "symbol", "unit_group", "enabled"]);
  crud("materials", "materials", ["code", "name", "category_id", "spec", "base_unit_id", "warning_qty", "enabled", "remark"]);
  crud("partners", "partners", ["type", "code", "name", "contact", "phone", "address", "category_note", "enabled", "remark"]);

  app.get("/api/bootstrap", requireAuth, (_req, res) => {
    res.json({
      categories: db.prepare("SELECT * FROM categories ORDER BY sort_order, name").all(),
      units: db.prepare("SELECT * FROM units ORDER BY name").all(),
      materials: db.prepare("SELECT m.*, c.name AS category_name, u.symbol AS base_unit FROM materials m JOIN categories c ON c.id=m.category_id JOIN units u ON u.id=m.base_unit_id ORDER BY m.name").all(),
      partners: db.prepare("SELECT * FROM partners ORDER BY type, name").all(),
      unitConversions: db.prepare("SELECT uc.*, fu.name AS from_unit_name, tu.name AS to_unit_name FROM unit_conversions uc JOIN units fu ON fu.id=uc.from_unit_id JOIN units tu ON tu.id=uc.to_unit_id WHERE uc.material_id IS NULL AND uc.enabled=1 ORDER BY fu.name, tu.name").all()
    });
  });

  app.get("/api/unit-conversions", requireAuth, (_req, res) => {
    res.json(db.prepare("SELECT uc.*, fu.name AS from_unit_name, tu.name AS to_unit_name FROM unit_conversions uc JOIN units fu ON fu.id=uc.from_unit_id JOIN units tu ON tu.id=uc.to_unit_id WHERE uc.material_id IS NULL AND uc.enabled=1 ORDER BY fu.name, tu.name").all());
  });
  app.post("/api/unit-conversions", requireAuth, (req, res) => {
    try {
      const fromUnitId = String(req.body.from_unit_id ?? "");
      const toUnitId = String(req.body.to_unit_id ?? "");
      const fromQty = d(req.body.from_qty);
      const toQty = d(req.body.to_qty);
      if (!fromUnitId || !toUnitId || fromUnitId === toUnitId) throw new Error("请选择两个不同的单位");
      if (!fromQty.gt(0) || !toQty.gt(0)) throw new Error("两边数量必须大于 0");
      const tx = db.transaction(() => {
        db.prepare("DELETE FROM unit_conversions WHERE material_id IS NULL AND ((from_unit_id=? AND to_unit_id=?) OR (from_unit_id=? AND to_unit_id=?))").run(fromUnitId, toUnitId, toUnitId, fromUnitId);
        db.prepare("INSERT INTO unit_conversions VALUES (?,?,?,?,?,?,?)").run(id("conv"), null, fromUnitId, toUnitId, toQty.div(fromQty).toFixed(9), 6, 1);
        db.prepare("INSERT INTO unit_conversions VALUES (?,?,?,?,?,?,?)").run(id("conv"), null, toUnitId, fromUnitId, fromQty.div(toQty).toFixed(9), 6, 1);
      });
      tx();
      audit(db, actor(req), "create", "unit_conversion", null, "success", { fromUnitId, toUnitId, fromQty: fromQty.toString(), toQty: toQty.toString() });
      res.status(201).json({ ok: true });
    } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.delete("/api/unit-conversions/:id", requireAuth, (req, res) => {
    try {
      const row = db.prepare("SELECT from_unit_id, to_unit_id FROM unit_conversions WHERE id=? AND material_id IS NULL AND enabled=1").get(req.params.id) as { from_unit_id: string; to_unit_id: string } | undefined;
      if (!row) throw new Error("换算关系不存在或已删除");
      db.prepare("DELETE FROM unit_conversions WHERE material_id IS NULL AND ((from_unit_id=? AND to_unit_id=?) OR (from_unit_id=? AND to_unit_id=?))").run(row.from_unit_id, row.to_unit_id, row.to_unit_id, row.from_unit_id);
      audit(db, actor(req), "delete", "unit_conversion", req.params.id, "success", row);
      res.json({ ok: true });
    } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });

  app.post("/api/purchase-orders", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      const orderId = id("po");
      const orderNo = nextNo(db, "purchase_orders", "order_no", "PO");
      db.prepare("INSERT INTO purchase_orders VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(orderId, orderNo, req.body.source_type ?? "经营备货", req.body.sales_order_id ?? null, req.body.supplier_id, req.body.order_date, req.body.expected_date ?? null, "已确认", "未到货", "未付款", "0", req.body.remark ?? null, now(), now());
      for (const item of req.body.items ?? []) {
        requirePositive(item.qty, "采购数量");
        requireNonNegative(item.price, "采购单价");
        const baseQty = convert(db, item.material_id, item.qty, item.unit_id);
        const amount = d(item.qty).mul(item.price).toFixed(2);
        db.prepare("INSERT INTO purchase_items VALUES (?,?,?,?,?,?,?,?)").run(id("poi"), orderId, item.material_id, String(item.qty), item.unit_id, baseQty, String(item.price), amount);
      }
      recalcPurchase(db, orderId);
      audit(db, actor(req), "create", "purchase_order", orderId);
      return db.prepare("SELECT * FROM purchase_orders WHERE id=?").get(orderId);
    });
    try { res.status(201).json(tx()); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.get("/api/purchase-orders", requireAuth, (_req, res) => res.json(db.prepare(`SELECT po.*, p.name AS supplier_name,
    (SELECT pi.material_id FROM purchase_items pi WHERE pi.order_id=po.id ORDER BY pi.id LIMIT 1) AS material_id,
    (SELECT m.name FROM purchase_items pi JOIN materials m ON m.id=pi.material_id WHERE pi.order_id=po.id ORDER BY pi.id LIMIT 1) AS material_name,
    (SELECT pi.unit_id FROM purchase_items pi WHERE pi.order_id=po.id ORDER BY pi.id LIMIT 1) AS unit_id,
    (SELECT u.symbol FROM purchase_items pi JOIN units u ON u.id=pi.unit_id WHERE pi.order_id=po.id ORDER BY pi.id LIMIT 1) AS unit,
    (SELECT CAST(pi.qty AS REAL) FROM purchase_items pi WHERE pi.order_id=po.id ORDER BY pi.id LIMIT 1) AS order_qty,
    (SELECT CAST(pi.price AS REAL) FROM purchase_items pi WHERE pi.order_id=po.id ORDER BY pi.id LIMIT 1) AS price,
    (SELECT COALESCE(SUM(CAST(gr.qty AS REAL)),0) FROM goods_receipts gr WHERE gr.purchase_order_id=po.id AND gr.voided=0) AS arrived_qty,
    (SELECT CAST(pi.qty AS REAL) FROM purchase_items pi WHERE pi.order_id=po.id ORDER BY pi.id LIMIT 1) - (SELECT COALESCE(SUM(CAST(gr.qty AS REAL)),0) FROM goods_receipts gr WHERE gr.purchase_order_id=po.id AND gr.voided=0) AS remaining_qty,
    COALESCE((SELECT SUM(CAST(amount AS REAL)) FROM purchase_payments pp WHERE pp.purchase_order_id=po.id AND pp.voided=0), 0) AS paid_amount,
    CAST(po.total_amount AS REAL) - COALESCE((SELECT SUM(CAST(amount AS REAL)) FROM purchase_payments pp WHERE pp.purchase_order_id=po.id AND pp.voided=0), 0) AS unpaid_amount
    FROM purchase_orders po JOIN partners p ON p.id=po.supplier_id ORDER BY po.created_at DESC`).all()));
  app.put("/api/purchase-orders/:id", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      const hasPosted = (db.prepare("SELECT (SELECT COUNT(*) FROM goods_receipts WHERE purchase_order_id=? AND voided=0) + (SELECT COUNT(*) FROM purchase_payments WHERE purchase_order_id=? AND voided=0) AS count").get(req.params.id, req.params.id) as { count: number }).count;
      if (hasPosted && "supplier_id" in req.body) throw new Error("已有入库或付款记录，不能修改供应商");
      if (hasPosted && Array.isArray(req.body.items)) throw new Error("已有入库或付款记录，不能修改采购明细");
      db.prepare("UPDATE purchase_orders SET source_type=?, supplier_id=COALESCE(?,supplier_id), order_date=?, expected_date=?, remark=?, updated_at=? WHERE id=?")
        .run(req.body.source_type, hasPosted ? null : req.body.supplier_id ?? null, req.body.order_date, req.body.expected_date ?? null, req.body.remark ?? null, now(), req.params.id);
      if (!hasPosted && Array.isArray(req.body.items)) {
        db.prepare("DELETE FROM purchase_items WHERE order_id=?").run(req.params.id);
        for (const item of req.body.items) {
          requirePositive(item.qty, "采购数量");
          requireNonNegative(item.price, "采购单价");
          const baseQty = convert(db, item.material_id, item.qty, item.unit_id);
          db.prepare("INSERT INTO purchase_items VALUES (?,?,?,?,?,?,?,?)").run(id("poi"), req.params.id, item.material_id, String(item.qty), item.unit_id, baseQty, String(item.price), d(item.qty).mul(item.price).toFixed(2));
        }
      }
      recalcPurchase(db, req.params.id);
      audit(db, actor(req), "update", "purchase_order", req.params.id, "success");
    });
    try {
      tx();
      res.json({ ok: true });
    } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.delete("/api/purchase-orders/:id", requireAuth, (req, res) => {
    try {
      const linked = (db.prepare("SELECT (SELECT COUNT(*) FROM goods_receipts WHERE purchase_order_id=?) + (SELECT COUNT(*) FROM purchase_payments WHERE purchase_order_id=?) AS count").get(req.params.id, req.params.id) as { count: number }).count;
      if (linked) throw new Error("采购订单已有入库或付款记录，请先删除关联业务后再删除订单");
      const result = db.prepare("DELETE FROM purchase_orders WHERE id=?").run(req.params.id);
      if (!result.changes) throw new Error("采购订单不存在或已删除");
      audit(db, actor(req), "delete", "purchase_order", req.params.id, "success");
      res.json({ ok: true });
    } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.get("/api/goods-receipts", requireAuth, (_req, res) => res.json(db.prepare("SELECT gr.id, gr.receipt_no, gr.purchase_order_id, gr.supplier_id, gr.material_id, gr.unit_id, gr.receipt_date, gr.batch_no, gr.qty, u.symbol AS unit, m.name AS material_name, gr.source_type, gr.remark FROM goods_receipts gr JOIN materials m ON m.id=gr.material_id JOIN units u ON u.id=gr.unit_id WHERE gr.voided=0 ORDER BY gr.created_at DESC").all()));
  app.post("/api/goods-receipts", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      let materialId = req.body.material_id;
      let unitId = req.body.unit_id;
      let supplierId = req.body.supplier_id ?? null;
      let qty = req.body.qty;
      if (req.body.purchase_order_id) {
        const order = db.prepare("SELECT supplier_id FROM purchase_orders WHERE id=?").get(req.body.purchase_order_id) as { supplier_id: string } | undefined;
        const item = db.prepare("SELECT material_id, unit_id, qty FROM purchase_items WHERE order_id=? ORDER BY id LIMIT 1").get(req.body.purchase_order_id) as { material_id: string; unit_id: string; qty: string } | undefined;
        if (!order || !item) throw new Error("采购订单不存在或缺少明细");
        materialId = materialId || item.material_id;
        unitId = unitId || item.unit_id;
        supplierId = supplierId || order.supplier_id;
        qty = qty || item.qty;
      }
      requirePositive(qty, "入库数量");
      const baseQty = convert(db, materialId, qty, unitId);
      if (req.body.purchase_order_id) {
        const ordered = (db.prepare("SELECT COALESCE(SUM(CAST(base_qty AS REAL)),0) AS v FROM purchase_items WHERE order_id=? AND material_id=?").get(req.body.purchase_order_id, materialId) as { v: number }).v;
        const arrived = (db.prepare("SELECT COALESCE(SUM(CAST(base_qty AS REAL)),0) AS v FROM goods_receipts WHERE voided=0 AND purchase_order_id=? AND material_id=?").get(req.body.purchase_order_id, materialId) as { v: number }).v;
        if (d(arrived).plus(baseQty).gt(ordered)) throw new Error("本次入库会超过采购订单剩余数量");
      }
      const receiptId = id("grn");
      const receiptNo = nextNo(db, "goods_receipts", "receipt_no", "GRN");
      const batchNo = req.body.batch_no || receiptNo;
      db.prepare("INSERT INTO goods_receipts VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(receiptId, receiptNo, req.body.purchase_order_id ?? null, supplierId, materialId, batchNo, String(qty), unitId, baseQty, req.body.receipt_date, req.body.source_type ?? "采购入库", req.body.remark ?? null, 0, now());
      db.prepare("INSERT INTO inventory_ledger VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id("flow"), nextNo(db, "inventory_ledger", "flow_no", "STK"), "采购入库", "goods_receipt", receiptId, materialId, batchNo, "in", String(qty), unitId, baseQty, req.body.receipt_date, req.body.remark ?? null, 0, now());
      if (req.body.purchase_order_id) recalcPurchase(db, req.body.purchase_order_id);
      audit(db, actor(req), "post", "goods_receipt", receiptId);
      return { id: receiptId, receipt_no: receiptNo };
    });
    try { res.status(201).json(tx()); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.post("/api/purchase-payments", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      requirePositive(req.body.amount, "付款金额");
      const po = db.prepare("SELECT total_amount FROM purchase_orders WHERE id=?").get(req.body.purchase_order_id) as { total_amount: string };
      const paid = (db.prepare("SELECT COALESCE(SUM(CAST(amount AS REAL)),0) AS v FROM purchase_payments WHERE voided=0 AND purchase_order_id=?").get(req.body.purchase_order_id) as { v: number }).v;
      if (d(paid).plus(req.body.amount).gt(po.total_amount)) throw new Error("累计付款不能超过采购订单金额");
      const pid = id("pay");
      db.prepare("INSERT INTO purchase_payments VALUES (?,?,?,?,?,?,?,?,?,?)").run(pid, nextNo(db, "purchase_payments", "payment_no", "PAY"), req.body.purchase_order_id, String(req.body.amount), req.body.paid_date, req.body.method ?? null, req.body.reference_no ?? null, req.body.remark ?? null, 0, now());
      recalcPurchase(db, req.body.purchase_order_id);
      audit(db, actor(req), "create", "purchase_payment", pid);
      return { id: pid };
    });
    try { res.status(201).json(tx()); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.put("/api/goods-receipts/:id", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      const row = db.prepare("SELECT * FROM goods_receipts WHERE id=? AND voided=0").get(req.params.id) as Row | undefined;
      if (!row) throw new Error("入库记录不存在或已删除");
      const materialId = String(req.body.material_id ?? row.material_id);
      const unitId = String(req.body.unit_id ?? row.unit_id);
      const qty = String(req.body.qty ?? row.qty);
      const batchNo = String(req.body.batch_no ?? row.batch_no);
      requirePositive(qty, "入库数量");
      const baseQty = convert(db, materialId, qty, unitId);
      if (row.purchase_order_id) {
        const ordered = (db.prepare("SELECT COALESCE(SUM(CAST(base_qty AS REAL)),0) AS v FROM purchase_items WHERE order_id=? AND material_id=?").get(row.purchase_order_id, materialId) as { v: number }).v;
        const arrived = (db.prepare("SELECT COALESCE(SUM(CAST(base_qty AS REAL)),0) AS v FROM goods_receipts WHERE voided=0 AND purchase_order_id=? AND material_id=? AND id!=?").get(row.purchase_order_id, materialId, req.params.id) as { v: number }).v;
        if (d(arrived).plus(baseQty).gt(ordered)) throw new Error("修改后入库数量会超过采购订单数量");
      }
      const availableAfterRemovingThis = ledgerBalance(db, String(row.material_id), String(row.batch_no)).minus(String(row.base_qty));
      if (availableAfterRemovingThis.lt(0)) throw new Error("该入库批次已有后续出库，不能修改数量或批次，请先删除后续业务");
      db.prepare("UPDATE goods_receipts SET material_id=?, batch_no=?, qty=?, unit_id=?, base_qty=?, receipt_date=?, source_type=?, remark=? WHERE id=?").run(materialId, batchNo, qty, unitId, baseQty, req.body.receipt_date ?? row.receipt_date, req.body.source_type ?? row.source_type, req.body.remark ?? null, req.params.id);
      db.prepare("UPDATE inventory_ledger SET material_id=?, batch_no=?, qty=?, unit_id=?, base_qty=?, flow_date=?, flow_type=?, remark=? WHERE source_type='goods_receipt' AND source_id=?").run(materialId, batchNo, qty, unitId, baseQty, req.body.receipt_date ?? row.receipt_date, req.body.source_type ?? row.source_type, req.body.remark ?? null, req.params.id);
      if (row.purchase_order_id) recalcPurchase(db, String(row.purchase_order_id));
    });
    try { tx(); audit(db, actor(req), "update", "goods_receipt", req.params.id); res.json({ ok: true }); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.delete("/api/goods-receipts/:id", requireAuth, (req, res) => {
    const tx = db.transaction(() => { const row = db.prepare("SELECT * FROM goods_receipts WHERE id=? AND voided=0").get(req.params.id) as Row | undefined; if (!row) throw new Error("入库记录不存在或已删除"); const balanceWithoutThis = ledgerBalance(db, String(row.material_id), String(row.batch_no)).minus(String(row.base_qty)); if (balanceWithoutThis.lt(0)) throw new Error("该批次已有后续出库，不能直接删除入库，请先删除关联出库或生产批次"); db.prepare("DELETE FROM inventory_ledger WHERE source_type='goods_receipt' AND source_id=?").run(req.params.id); db.prepare("DELETE FROM goods_receipts WHERE id=?").run(req.params.id); if (row.purchase_order_id) recalcPurchase(db, String(row.purchase_order_id)); }); try { tx(); audit(db, actor(req), "delete", "goods_receipt", req.params.id); res.json({ ok: true }); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });

  app.post("/api/sales-orders", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      const orderId = id("so");
      db.prepare("INSERT INTO sales_orders VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").run(orderId, nextNo(db, "sales_orders", "order_no", "SO"), req.body.customer_id, req.body.order_date, req.body.expected_date ?? null, "已确认", "未安排", "未发货", "未收款", "0", req.body.remark ?? null, now(), now());
      for (const item of req.body.items ?? []) {
        requirePositive(item.qty, "销售数量");
        requireNonNegative(item.price, "销售单价");
        const baseQty = convert(db, item.material_id, item.qty, item.unit_id);
        db.prepare("INSERT INTO sales_items VALUES (?,?,?,?,?,?,?,?)").run(id("soi"), orderId, item.material_id, String(item.qty), item.unit_id, baseQty, String(item.price), d(item.qty).mul(item.price).toFixed(2));
      }
      recalcSale(db, orderId);
      audit(db, actor(req), "create", "sales_order", orderId);
      return db.prepare("SELECT * FROM sales_orders WHERE id=?").get(orderId);
    });
    try { res.status(201).json(tx()); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.get("/api/sales-orders", requireAuth, (_req, res) => res.json(db.prepare(`SELECT so.*, p.name AS customer_name,
    (SELECT si.material_id FROM sales_items si WHERE si.order_id=so.id ORDER BY si.id LIMIT 1) AS material_id,
    (SELECT m.name FROM sales_items si JOIN materials m ON m.id=si.material_id WHERE si.order_id=so.id ORDER BY si.id LIMIT 1) AS material_name,
    (SELECT si.unit_id FROM sales_items si WHERE si.order_id=so.id ORDER BY si.id LIMIT 1) AS unit_id,
    (SELECT u.symbol FROM sales_items si JOIN units u ON u.id=si.unit_id WHERE si.order_id=so.id ORDER BY si.id LIMIT 1) AS unit,
    (SELECT CAST(si.qty AS REAL) FROM sales_items si WHERE si.order_id=so.id ORDER BY si.id LIMIT 1) AS order_qty,
    (SELECT CAST(si.price AS REAL) FROM sales_items si WHERE si.order_id=so.id ORDER BY si.id LIMIT 1) AS price,
    COALESCE((SELECT SUM(CAST(dorder.qty AS REAL)) FROM delivery_orders dorder WHERE dorder.sales_order_id=so.id AND dorder.voided=0), 0) AS delivered_qty,
    COALESCE((SELECT CAST(si.qty AS REAL) FROM sales_items si WHERE si.order_id=so.id ORDER BY si.id LIMIT 1), 0) - COALESCE((SELECT SUM(CAST(dorder.qty AS REAL)) FROM delivery_orders dorder WHERE dorder.sales_order_id=so.id AND dorder.voided=0), 0) AS undelivered_qty,
    COALESCE((SELECT SUM(CAST(pt.plan_qty AS REAL)) FROM production_tasks pt WHERE pt.sales_order_id=so.id AND pt.status!='已取消'), 0) AS planned_qty,
    COALESCE((SELECT SUM(CASE WHEN il.direction='in' THEN CAST(il.qty AS REAL) ELSE 0 END) FROM production_tasks pt JOIN production_batches pb ON pb.task_id=pt.id AND pb.voided=0 JOIN inventory_ledger il ON il.source_type='production_batch' AND il.source_id=pb.id AND il.voided=0 WHERE pt.sales_order_id=so.id AND il.material_id=(SELECT si.material_id FROM sales_items si WHERE si.order_id=so.id ORDER BY si.id LIMIT 1)), 0) AS produced_qty,
    MAX(COALESCE((SELECT CAST(si.qty AS REAL) FROM sales_items si WHERE si.order_id=so.id ORDER BY si.id LIMIT 1), 0) - COALESCE((SELECT SUM(CAST(pt.plan_qty AS REAL)) FROM production_tasks pt WHERE pt.sales_order_id=so.id AND pt.status!='已取消'), 0), 0) AS remaining_plan_qty,
    COALESCE((SELECT SUM(CAST(amount AS REAL)) FROM sales_receipts sr WHERE sr.sales_order_id=so.id AND sr.voided=0), 0) AS received_amount,
    CAST(so.total_amount AS REAL) - COALESCE((SELECT SUM(CAST(amount AS REAL)) FROM sales_receipts sr WHERE sr.sales_order_id=so.id AND sr.voided=0), 0) AS unreceived_amount
    FROM sales_orders so JOIN partners p ON p.id=so.customer_id ORDER BY so.created_at DESC`).all()));
  app.put("/api/sales-orders/:id", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      const linked = (db.prepare("SELECT (SELECT COUNT(*) FROM delivery_orders WHERE sales_order_id=? AND voided=0) + (SELECT COUNT(*) FROM sales_receipts WHERE sales_order_id=? AND voided=0) + (SELECT COUNT(*) FROM production_tasks WHERE sales_order_id=? AND status!='已取消') AS count").get(req.params.id, req.params.id, req.params.id) as { count: number }).count;
      if (linked && "customer_id" in req.body) throw new Error("已有生产、交付或收款记录，不能修改客户");
      if (linked && Array.isArray(req.body.items)) throw new Error("已有生产、交付或收款记录，不能修改销售明细");
      db.prepare("UPDATE sales_orders SET customer_id=COALESCE(?,customer_id), order_date=?, expected_date=?, remark=?, updated_at=? WHERE id=?")
        .run(linked ? null : req.body.customer_id ?? null, req.body.order_date, req.body.expected_date ?? null, req.body.remark ?? null, now(), req.params.id);
      if (!linked && Array.isArray(req.body.items)) {
        db.prepare("DELETE FROM sales_items WHERE order_id=?").run(req.params.id);
        for (const item of req.body.items) {
          requirePositive(item.qty, "销售数量");
          requireNonNegative(item.price, "销售单价");
          const baseQty = convert(db, item.material_id, item.qty, item.unit_id);
          db.prepare("INSERT INTO sales_items VALUES (?,?,?,?,?,?,?,?)").run(id("soi"), req.params.id, item.material_id, String(item.qty), item.unit_id, baseQty, String(item.price), d(item.qty).mul(item.price).toFixed(2));
        }
      }
      recalcSale(db, req.params.id);
      audit(db, actor(req), "update", "sales_order", req.params.id, "success");
    });
    try {
      tx();
      res.json({ ok: true });
    } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.delete("/api/sales-orders/:id", requireAuth, (req, res) => {
    try {
      const linked = (db.prepare("SELECT (SELECT COUNT(*) FROM delivery_orders WHERE sales_order_id=?) + (SELECT COUNT(*) FROM sales_receipts WHERE sales_order_id=?) + (SELECT COUNT(*) FROM production_tasks WHERE sales_order_id=?) AS count").get(req.params.id, req.params.id, req.params.id) as { count: number }).count;
      if (linked) throw new Error("销售订单已有生产、交付或收款记录，请先删除关联业务后再删除订单");
      const result = db.prepare("DELETE FROM sales_orders WHERE id=?").run(req.params.id);
      if (!result.changes) throw new Error("销售订单不存在或已删除");
      audit(db, actor(req), "delete", "sales_order", req.params.id, "success");
      res.json({ ok: true });
    } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.get("/api/purchase-payments", requireAuth, (_req, res) => res.json(db.prepare("SELECT pp.id, pp.payment_no, po.order_no, pp.amount, pp.paid_date, pp.method, pp.reference_no, pp.remark FROM purchase_payments pp JOIN purchase_orders po ON po.id=pp.purchase_order_id WHERE pp.voided=0 ORDER BY pp.created_at DESC").all()));
  app.put("/api/purchase-payments/:id", requireAuth, (req, res) => { const tx = db.transaction(() => { requirePositive(req.body.amount, "付款金额"); const row = db.prepare("SELECT purchase_order_id FROM purchase_payments WHERE id=? AND voided=0").get(req.params.id) as { purchase_order_id?: string } | undefined; if (!row) throw new Error("付款记录不存在或已删除"); const total = (db.prepare("SELECT total_amount FROM purchase_orders WHERE id=?").get(row.purchase_order_id) as { total_amount: string }).total_amount; const other = (db.prepare("SELECT COALESCE(SUM(CAST(amount AS REAL)),0) AS value FROM purchase_payments WHERE purchase_order_id=? AND voided=0 AND id!=?").get(row.purchase_order_id, req.params.id) as { value: number }).value; if (d(other).plus(req.body.amount).gt(total)) throw new Error("累计付款不能超过采购订单金额"); db.prepare("UPDATE purchase_payments SET amount=?, paid_date=?, method=?, reference_no=?, remark=? WHERE id=?").run(String(req.body.amount), req.body.paid_date, req.body.method ?? null, req.body.reference_no ?? null, req.body.remark ?? null, req.params.id); recalcPurchase(db, row.purchase_order_id!); }); try { tx(); audit(db, actor(req), "update", "purchase_payment", req.params.id); res.json({ ok: true }); } catch (error) { res.status(400).json({ error: (error as Error).message }); } });
  app.delete("/api/purchase-payments/:id", requireAuth, (req, res) => { const tx = db.transaction(() => { const row = db.prepare("SELECT purchase_order_id FROM purchase_payments WHERE id=? AND voided=0").get(req.params.id) as { purchase_order_id?: string } | undefined; if (!row) throw new Error("付款记录不存在或已删除"); db.prepare("DELETE FROM purchase_payments WHERE id=?").run(req.params.id); recalcPurchase(db, row.purchase_order_id!); }); try { tx(); audit(db, actor(req), "delete", "purchase_payment", req.params.id); res.json({ ok: true }); } catch (error) { res.status(400).json({ error: (error as Error).message }); } });

  app.post("/api/production-tasks", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      requirePositive(req.body.plan_qty, "计划数量");
      for (const input of req.body.planned_inputs ?? []) requirePositive(input.qty, "计划原料数量");
      const taskId = id("mo");
      const baseQty = convert(db, req.body.product_id, req.body.plan_qty, req.body.unit_id);
      db.prepare("INSERT INTO production_tasks (id,task_no,sales_order_id,production_type,product_id,plan_qty,unit_id,base_plan_qty,plan_date,status,remark,created_at,updated_at,planned_inputs_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(taskId, nextNo(db, "production_tasks", "task_no", "MO"), req.body.sales_order_id ?? null, req.body.production_type ?? "库存备货", req.body.product_id, String(req.body.plan_qty), req.body.unit_id, baseQty, req.body.plan_date, "进行中", req.body.remark ?? null, now(), now(), JSON.stringify(req.body.planned_inputs ?? []));
      if (req.body.sales_order_id) recalcSale(db, req.body.sales_order_id);
      audit(db, actor(req), "create", "production_task", taskId);
      return db.prepare("SELECT * FROM production_tasks WHERE id=?").get(taskId);
    });
    try { res.status(201).json(tx()); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.get("/api/production-tasks", requireAuth, (_req, res) => {
    const rows = db.prepare("SELECT pt.*, m.name AS product_name, u.symbol AS unit FROM production_tasks pt JOIN materials m ON m.id=pt.product_id JOIN units u ON u.id=pt.unit_id ORDER BY pt.created_at DESC").all() as Row[];
    res.json(rows.map((row) => {
      const produced = (db.prepare("SELECT COALESCE(SUM(CAST(l.qty AS REAL)),0) AS v FROM production_batches pb JOIN inventory_ledger l ON l.source_type='production_batch' AND l.source_id=pb.id AND l.direction='in' AND l.voided=0 WHERE pb.voided=0 AND pb.task_id=? AND l.material_id=?").get(row.id, row.product_id) as { v: number }).v;
      return {
        ...row,
        planned_input_summary: materialJsonSummary(db, row.planned_inputs_json),
        produced_qty: produced,
        remaining_production_qty: Math.max(0, Number(row.plan_qty ?? 0) - produced)
      };
    }));
  });
  app.put("/api/production-tasks/:id", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      const task = db.prepare("SELECT sales_order_id FROM production_tasks WHERE id=? AND status!='已取消'").get(req.params.id) as { sales_order_id?: string } | undefined;
      if (!task) throw new Error("生产计划不存在或已取消");
      const batches = (db.prepare("SELECT COUNT(*) AS c FROM production_batches WHERE task_id=? AND voided=0").get(req.params.id) as { c: number }).c;
      if (batches) throw new Error("生产计划已有生产批次，不能直接编辑，请先删除生产批次");
      requirePositive(req.body.plan_qty, "计划数量");
      for (const input of req.body.planned_inputs ?? []) requirePositive(input.qty, "计划原料数量");
      const baseQty = convert(db, req.body.product_id, req.body.plan_qty, req.body.unit_id);
      db.prepare("UPDATE production_tasks SET sales_order_id=?, production_type=?, product_id=?, plan_qty=?, unit_id=?, base_plan_qty=?, plan_date=?, remark=?, planned_inputs_json=?, updated_at=? WHERE id=?")
        .run(req.body.sales_order_id || null, req.body.production_type ?? "库存备货", req.body.product_id, String(req.body.plan_qty), req.body.unit_id, baseQty, req.body.plan_date, req.body.remark ?? null, JSON.stringify(req.body.planned_inputs ?? []), now(), req.params.id);
      if (task.sales_order_id) recalcSale(db, task.sales_order_id);
      if (req.body.sales_order_id) recalcSale(db, req.body.sales_order_id);
    });
    try { tx(); audit(db, actor(req), "update", "production_task", req.params.id); res.json({ ok: true }); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.delete("/api/production-tasks/:id", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      const task = db.prepare("SELECT sales_order_id FROM production_tasks WHERE id=?").get(req.params.id) as { sales_order_id?: string } | undefined;
      if (!task) throw new Error("生产计划不存在或已删除");
      const batches = (db.prepare("SELECT COUNT(*) AS c FROM production_batches WHERE task_id=?").get(req.params.id) as { c: number }).c;
      if (batches) throw new Error("生产计划已有生产批次，不能直接删除，请先删除生产批次");
      db.prepare("DELETE FROM production_tasks WHERE id=?").run(req.params.id);
      if (task.sales_order_id) recalcSale(db, task.sales_order_id);
    });
    try { tx(); audit(db, actor(req), "delete", "production_task", req.params.id); res.json({ ok: true }); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.get("/api/production-batches", requireAuth, (_req, res) => {
    const rows = db.prepare("SELECT pb.id, pb.task_id, pt.task_no, pb.batch_no, pb.production_date, pb.inputs_json, pb.outputs_json, pb.loss_note, pb.created_at FROM production_batches pb JOIN production_tasks pt ON pt.id=pb.task_id WHERE pb.voided=0 ORDER BY pb.created_at DESC").all() as Row[];
    res.json(rows.map((row) => ({
      ...row,
      input_summary: materialJsonSummary(db, row.inputs_json),
      output_summary: materialJsonSummary(db, row.outputs_json)
    })));
  });
  app.post("/api/production-batches", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      const batchId = id("pb");
      const batchNo = nextNo(db, "production_batches", "batch_no", "PB");
      for (const input of req.body.inputs ?? []) {
        requirePositive(input.qty, "投入数量");
        const baseQty = convert(db, input.material_id, input.qty, input.unit_id);
        if (ledgerBalance(db, input.material_id).lt(baseQty)) throw new Error("原材料库存总量不足");
      }
      db.prepare("INSERT INTO production_batches VALUES (?,?,?,?,?,?,?,?,?)").run(batchId, batchNo, req.body.task_id, req.body.production_date, JSON.stringify(req.body.inputs ?? []), JSON.stringify(req.body.outputs ?? []), req.body.loss_note ?? null, 0, now());
      for (const input of req.body.inputs ?? []) {
        const baseQty = convert(db, input.material_id, input.qty, input.unit_id);
        db.prepare("INSERT INTO inventory_ledger VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id("flow"), nextNo(db, "inventory_ledger", "flow_no", "STK"), "生产领料出库", "production_batch", batchId, input.material_id, input.batch_no ?? "总量领用", "out", String(input.qty), input.unit_id, baseQty, req.body.production_date, null, 0, now());
      }
      for (const output of req.body.outputs ?? []) {
        requirePositive(output.qty, "产出数量");
        const baseQty = convert(db, output.material_id, output.qty, output.unit_id);
        db.prepare("INSERT INTO inventory_ledger VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id("flow"), nextNo(db, "inventory_ledger", "flow_no", "STK"), output.output_type === "副产品" ? "生产副产品入库" : "生产成品入库", "production_batch", batchId, output.material_id, output.batch_no ?? batchNo, "in", String(output.qty), output.unit_id, baseQty, req.body.production_date, null, 0, now());
      }
      const task = db.prepare("SELECT sales_order_id FROM production_tasks WHERE id=?").get(req.body.task_id) as { sales_order_id?: string };
      db.prepare("UPDATE production_tasks SET status='已完成', updated_at=? WHERE id=?").run(now(), req.body.task_id);
      if (task?.sales_order_id) recalcSale(db, task.sales_order_id);
      audit(db, actor(req), "post", "production_batch", batchId);
      return { id: batchId, batch_no: batchNo };
    });
    try { res.status(201).json(tx()); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.put("/api/production-batches/:id", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      const row = db.prepare("SELECT id, task_id FROM production_batches WHERE id=? AND voided=0").get(req.params.id) as { id: string; task_id: string } | undefined;
      if (!row) throw new Error("生产批次不存在或已删除");
      if (Array.isArray(req.body.inputs) || Array.isArray(req.body.outputs)) {
        const oldOutputs = db.prepare("SELECT material_id, batch_no, base_qty FROM inventory_ledger WHERE source_type='production_batch' AND source_id=? AND direction='in' AND voided=0").all(req.params.id) as { material_id: string; batch_no: string; base_qty: string }[];
        for (const output of oldOutputs) {
          const withoutThisOutput = ledgerBalance(db, output.material_id, output.batch_no).minus(output.base_qty);
          if (withoutThisOutput.lt(0)) throw new Error(`成品批次 ${output.batch_no} 已被交付或领用，不能修改生产批次明细`);
        }
        const oldInputs = db.prepare("SELECT material_id, SUM(CAST(base_qty AS REAL)) AS base_qty FROM inventory_ledger WHERE source_type='production_batch' AND source_id=? AND direction='out' AND voided=0 GROUP BY material_id").all(req.params.id) as { material_id: string; base_qty: number }[];
        for (const input of req.body.inputs ?? []) {
          requirePositive(input.qty, "投入数量");
          const baseQty = convert(db, input.material_id, input.qty, input.unit_id);
          const oldInput = oldInputs.find((item) => item.material_id === input.material_id)?.base_qty ?? 0;
          if (ledgerBalance(db, input.material_id).plus(oldInput).lt(baseQty)) throw new Error("原材料库存总量不足");
        }
        for (const output of req.body.outputs ?? []) requirePositive(output.qty, "产出数量");
        db.prepare("DELETE FROM inventory_ledger WHERE source_type='production_batch' AND source_id=?").run(req.params.id);
        for (const input of req.body.inputs ?? []) {
          const baseQty = convert(db, input.material_id, input.qty, input.unit_id);
          db.prepare("INSERT INTO inventory_ledger VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id("flow"), nextNo(db, "inventory_ledger", "flow_no", "STK"), "生产领料出库", "production_batch", req.params.id, input.material_id, input.batch_no ?? "总量领用", "out", String(input.qty), input.unit_id, baseQty, req.body.production_date, null, 0, now());
        }
        const batch = db.prepare("SELECT batch_no FROM production_batches WHERE id=?").get(req.params.id) as { batch_no: string };
        for (const output of req.body.outputs ?? []) {
          const baseQty = convert(db, output.material_id, output.qty, output.unit_id);
          db.prepare("INSERT INTO inventory_ledger VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id("flow"), nextNo(db, "inventory_ledger", "flow_no", "STK"), output.output_type === "副产品" ? "生产副产品入库" : "生产成品入库", "production_batch", req.params.id, output.material_id, output.batch_no ?? batch.batch_no, "in", String(output.qty), output.unit_id, baseQty, req.body.production_date, null, 0, now());
        }
      } else {
        db.prepare("UPDATE inventory_ledger SET flow_date=? WHERE source_type='production_batch' AND source_id=?").run(req.body.production_date, req.params.id);
      }
      db.prepare("UPDATE production_batches SET task_id=?, production_date=?, inputs_json=COALESCE(?,inputs_json), outputs_json=COALESCE(?,outputs_json), loss_note=? WHERE id=?").run(req.body.task_id ?? row.task_id, req.body.production_date, Array.isArray(req.body.inputs) ? JSON.stringify(req.body.inputs) : null, Array.isArray(req.body.outputs) ? JSON.stringify(req.body.outputs) : null, req.body.loss_note ?? null, req.params.id);
      recalcTask(db, row.task_id);
      if (req.body.task_id && req.body.task_id !== row.task_id) recalcTask(db, req.body.task_id);
      audit(db, actor(req), "update", "production_batch", req.params.id);
    });
    try {
      tx();
      res.json({ ok: true });
    } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.delete("/api/production-batches/:id", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      const row = db.prepare("SELECT task_id FROM production_batches WHERE id=? AND voided=0").get(req.params.id) as { task_id: string } | undefined;
      if (!row) throw new Error("生产批次不存在或已删除");
      const outputs = db.prepare("SELECT material_id, batch_no, base_qty FROM inventory_ledger WHERE source_type='production_batch' AND source_id=? AND direction='in' AND voided=0").all(req.params.id) as { material_id: string; batch_no: string; base_qty: string }[];
      for (const output of outputs) {
        const withoutThisOutput = ledgerBalance(db, output.material_id, output.batch_no).minus(output.base_qty);
        if (withoutThisOutput.lt(0)) throw new Error(`成品批次 ${output.batch_no} 已被交付或领用，不能删除生产批次`);
      }
      db.prepare("DELETE FROM inventory_ledger WHERE source_type='production_batch' AND source_id=?").run(req.params.id);
      db.prepare("DELETE FROM production_batches WHERE id=?").run(req.params.id);
      recalcTask(db, row.task_id);
    });
    try { tx(); audit(db, actor(req), "delete", "production_batch", req.params.id); res.json({ ok: true }); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });

  app.post("/api/delivery-orders", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      requirePositive(req.body.qty, "交付数量");
      const baseQty = convert(db, req.body.material_id, req.body.qty, req.body.unit_id);
      const ordered = (db.prepare("SELECT COALESCE(SUM(CAST(base_qty AS REAL)),0) AS v FROM sales_items WHERE order_id=? AND material_id=?").get(req.body.sales_order_id, req.body.material_id) as { v: number }).v;
      const delivered = (db.prepare("SELECT COALESCE(SUM(CAST(base_qty AS REAL)),0) AS v FROM delivery_orders WHERE voided=0 AND sales_order_id=? AND material_id=?").get(req.body.sales_order_id, req.body.material_id) as { v: number }).v;
      if (d(delivered).plus(baseQty).gt(ordered)) throw new Error("本次出库会超过销售订单剩余数量");
      const batchNo = String(req.body.batch_no || "总量出库");
      const useBatchBalance = batchNo !== "总量出库" && !batchNo.includes("，") && !batchNo.includes(",");
      if (ledgerBalance(db, req.body.material_id, useBatchBalance ? batchNo : undefined).lt(baseQty)) throw new Error(useBatchBalance ? "成品批次库存不足" : "成品库存总量不足");
      const did = id("do");
      db.prepare("INSERT INTO delivery_orders VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(did, nextNo(db, "delivery_orders", "delivery_no", "DO"), req.body.sales_order_id, req.body.material_id, batchNo, String(req.body.qty), req.body.unit_id, baseQty, req.body.delivery_date, 0, now());
      db.prepare("INSERT INTO inventory_ledger VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id("flow"), nextNo(db, "inventory_ledger", "flow_no", "STK"), "销售出库", "delivery_order", did, req.body.material_id, batchNo, "out", String(req.body.qty), req.body.unit_id, baseQty, req.body.delivery_date, null, 0, now());
      recalcSale(db, req.body.sales_order_id);
      audit(db, actor(req), "post", "delivery_order", did);
      return { id: did };
    });
    try { res.status(201).json(tx()); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.post("/api/sales-receipts", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      requirePositive(req.body.amount, "收款金额");
      const so = db.prepare("SELECT total_amount FROM sales_orders WHERE id=?").get(req.body.sales_order_id) as { total_amount: string };
      const received = (db.prepare("SELECT COALESCE(SUM(CAST(amount AS REAL)),0) AS v FROM sales_receipts WHERE voided=0 AND sales_order_id=?").get(req.body.sales_order_id) as { v: number }).v;
      if (d(received).plus(req.body.amount).gt(so.total_amount)) throw new Error("累计收款不能超过销售订单金额");
      const rid = id("rec");
      db.prepare("INSERT INTO sales_receipts VALUES (?,?,?,?,?,?,?,?,?,?)").run(rid, nextNo(db, "sales_receipts", "receipt_no", "REC"), req.body.sales_order_id, String(req.body.amount), req.body.received_date, req.body.method ?? null, req.body.reference_no ?? null, req.body.remark ?? null, 0, now());
      recalcSale(db, req.body.sales_order_id);
      audit(db, actor(req), "create", "sales_receipt", rid);
      return { id: rid };
    });
    try { res.status(201).json(tx()); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.get("/api/delivery-orders", requireAuth, (_req, res) => res.json(db.prepare("SELECT dorder.id, dorder.sales_order_id, dorder.material_id, dorder.unit_id, dorder.delivery_no, so.order_no, dorder.delivery_date, dorder.batch_no, dorder.qty, u.symbol AS unit, m.name AS material_name FROM delivery_orders dorder JOIN sales_orders so ON so.id=dorder.sales_order_id JOIN materials m ON m.id=dorder.material_id JOIN units u ON u.id=dorder.unit_id WHERE dorder.voided=0 ORDER BY dorder.created_at DESC").all()));
  app.put("/api/delivery-orders/:id", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      const row = db.prepare("SELECT * FROM delivery_orders WHERE id=? AND voided=0").get(req.params.id) as Row | undefined;
      if (!row) throw new Error("交付记录不存在或已删除");
      const materialId = String(req.body.material_id ?? row.material_id);
      const unitId = String(req.body.unit_id ?? row.unit_id);
      const qty = String(req.body.qty ?? row.qty);
      const batchNo = String(req.body.batch_no ?? row.batch_no ?? "总量出库");
      requirePositive(qty, "交付数量");
      const baseQty = convert(db, materialId, qty, unitId);
      const ordered = (db.prepare("SELECT COALESCE(SUM(CAST(base_qty AS REAL)),0) AS v FROM sales_items WHERE order_id=? AND material_id=?").get(row.sales_order_id, materialId) as { v: number }).v;
      const delivered = (db.prepare("SELECT COALESCE(SUM(CAST(base_qty AS REAL)),0) AS v FROM delivery_orders WHERE voided=0 AND sales_order_id=? AND material_id=? AND id!=?").get(row.sales_order_id, materialId, req.params.id) as { v: number }).v;
      if (d(delivered).plus(baseQty).gt(ordered)) throw new Error("修改后交付数量会超过销售订单数量");
      const oldBatch = String(row.batch_no ?? "总量出库");
      const useBatchBalance = batchNo !== "总量出库" && !batchNo.includes("，") && !batchNo.includes(",");
      const sameBalanceScope = materialId === String(row.material_id) && batchNo === oldBatch;
      const availableIncludingThis = ledgerBalance(db, materialId, useBatchBalance ? batchNo : undefined).plus(sameBalanceScope ? String(row.base_qty) : 0);
      if (availableIncludingThis.lt(baseQty)) throw new Error("成品批次库存不足，不能修改为该数量");
      db.prepare("UPDATE delivery_orders SET material_id=?, batch_no=?, qty=?, unit_id=?, base_qty=?, delivery_date=? WHERE id=?").run(materialId, batchNo, qty, unitId, baseQty, req.body.delivery_date ?? row.delivery_date, req.params.id);
      db.prepare("UPDATE inventory_ledger SET material_id=?, batch_no=?, qty=?, unit_id=?, base_qty=?, flow_date=? WHERE source_type='delivery_order' AND source_id=?").run(materialId, batchNo, qty, unitId, baseQty, req.body.delivery_date ?? row.delivery_date, req.params.id);
      recalcSale(db, String(row.sales_order_id));
    });
    try { tx(); audit(db, actor(req), "update", "delivery_order", req.params.id); res.json({ ok: true }); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.delete("/api/delivery-orders/:id", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      const row = db.prepare("SELECT sales_order_id FROM delivery_orders WHERE id=? AND voided=0").get(req.params.id) as { sales_order_id: string } | undefined;
      if (!row) throw new Error("交付记录不存在或已删除");
      db.prepare("DELETE FROM inventory_ledger WHERE source_type='delivery_order' AND source_id=?").run(req.params.id);
      db.prepare("DELETE FROM delivery_orders WHERE id=?").run(req.params.id);
      recalcSale(db, row.sales_order_id);
    });
    try { tx(); audit(db, actor(req), "delete", "delivery_order", req.params.id); res.json({ ok: true }); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.get("/api/sales-receipts", requireAuth, (_req, res) => res.json(db.prepare("SELECT sr.id, sr.sales_order_id, sr.receipt_no, so.order_no, sr.amount, sr.received_date, sr.method, sr.reference_no, sr.remark FROM sales_receipts sr JOIN sales_orders so ON so.id=sr.sales_order_id WHERE sr.voided=0 ORDER BY sr.created_at DESC").all()));
  app.put("/api/sales-receipts/:id", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      requirePositive(req.body.amount, "收款金额");
      const row = db.prepare("SELECT sales_order_id FROM sales_receipts WHERE id=? AND voided=0").get(req.params.id) as { sales_order_id: string } | undefined;
      if (!row) throw new Error("收款记录不存在或已删除");
      const total = (db.prepare("SELECT total_amount FROM sales_orders WHERE id=?").get(row.sales_order_id) as { total_amount: string }).total_amount;
      const other = (db.prepare("SELECT COALESCE(SUM(CAST(amount AS REAL)),0) AS value FROM sales_receipts WHERE sales_order_id=? AND voided=0 AND id!=?").get(row.sales_order_id, req.params.id) as { value: number }).value;
      if (d(other).plus(req.body.amount).gt(total)) throw new Error("累计收款不能超过销售订单金额");
      db.prepare("UPDATE sales_receipts SET amount=?, received_date=?, method=?, reference_no=?, remark=? WHERE id=?").run(String(req.body.amount), req.body.received_date, req.body.method ?? null, req.body.reference_no ?? null, req.body.remark ?? null, req.params.id);
      recalcSale(db, row.sales_order_id);
    });
    try { tx(); audit(db, actor(req), "update", "sales_receipt", req.params.id); res.json({ ok: true }); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });
  app.delete("/api/sales-receipts/:id", requireAuth, (req, res) => {
    const tx = db.transaction(() => {
      const row = db.prepare("SELECT sales_order_id FROM sales_receipts WHERE id=? AND voided=0").get(req.params.id) as { sales_order_id: string } | undefined;
      if (!row) throw new Error("收款记录不存在或已删除");
      db.prepare("DELETE FROM sales_receipts WHERE id=?").run(req.params.id);
      recalcSale(db, row.sales_order_id);
    });
    try { tx(); audit(db, actor(req), "delete", "sales_receipt", req.params.id); res.json({ ok: true }); } catch (error) { res.status(400).json({ error: (error as Error).message }); }
  });

  app.get("/api/inventory", requireAuth, (_req, res) => {
    res.json(db.prepare(`
      SELECT m.id AS material_id, m.name AS material_name, c.name AS category_name, l.batch_no, l.flow_date,
        SUM(CASE WHEN l.direction='in' THEN CAST(l.base_qty AS REAL) ELSE -CAST(l.base_qty AS REAL) END) AS base_qty,
        u.symbol AS base_unit
      FROM inventory_ledger l
      JOIN materials m ON m.id=l.material_id JOIN categories c ON c.id=m.category_id JOIN units u ON u.id=m.base_unit_id
      WHERE l.voided=0 GROUP BY m.id, l.batch_no ORDER BY m.name, l.batch_no
    `).all());
  });
  app.get("/api/inventory-ledger", requireAuth, (_req, res) => {
    res.json(db.prepare(`
      SELECT l.id, l.flow_no, l.flow_type, l.source_type, l.source_id, l.material_id, m.name AS material_name, c.name AS category_name,
        l.batch_no, l.direction, CASE WHEN l.direction='in' THEN '入库' ELSE '出库' END AS direction_name,
        l.qty, u.symbol AS unit, l.base_qty, bu.symbol AS base_unit, l.flow_date, l.remark, l.created_at
      FROM inventory_ledger l
      JOIN materials m ON m.id=l.material_id
      JOIN categories c ON c.id=m.category_id
      JOIN units u ON u.id=l.unit_id
      JOIN units bu ON bu.id=m.base_unit_id
      WHERE l.voided=0
      ORDER BY l.created_at DESC
    `).all());
  });
  app.get("/api/dashboard", requireAuth, (_req, res) => {
    const inventory = db.prepare("SELECT * FROM inventory_ledger WHERE voided=0").all();
    res.json({
      rawStockBatches: (db.prepare("SELECT COUNT(*) AS c FROM inventory_ledger l JOIN materials m ON m.id=l.material_id JOIN categories c ON c.id=m.category_id WHERE c.name='原材料' AND l.voided=0").get() as { c: number }).c,
      productStockBatches: (db.prepare("SELECT COUNT(*) AS c FROM inventory_ledger l JOIN materials m ON m.id=l.material_id JOIN categories c ON c.id=m.category_id WHERE c.name='成品' AND l.voided=0").get() as { c: number }).c,
      pendingPurchases: (db.prepare("SELECT COUNT(*) AS c FROM purchase_orders WHERE arrival_status!='全部到货' AND status!='已取消'").get() as { c: number }).c,
      pendingSales: (db.prepare("SELECT COUNT(*) AS c FROM sales_orders WHERE delivery_status!='全部发货' AND status!='已取消'").get() as { c: number }).c,
      unpaidPurchases: (db.prepare("SELECT COUNT(*) AS c FROM purchase_orders WHERE payment_status!='已付款' AND status!='已取消'").get() as { c: number }).c,
      unreceivedSales: (db.prepare("SELECT COUNT(*) AS c FROM sales_orders WHERE receipt_status!='已收款' AND status!='已取消'").get() as { c: number }).c,
      unpaidAmount: (db.prepare("SELECT COALESCE(SUM(CAST(total_amount AS REAL) - COALESCE((SELECT SUM(CAST(amount AS REAL)) FROM purchase_payments pp WHERE pp.purchase_order_id=po.id AND pp.voided=0),0)),0) AS v FROM purchase_orders po WHERE payment_status!='已付款'").get() as { v: number }).v,
      unreceivedAmount: (db.prepare("SELECT COALESCE(SUM(CAST(total_amount AS REAL) - COALESCE((SELECT SUM(CAST(amount AS REAL)) FROM sales_receipts sr WHERE sr.sales_order_id=so.id AND sr.voided=0),0)),0) AS v FROM sales_orders so WHERE receipt_status!='已收款'").get() as { v: number }).v,
      ledgerRows: inventory.length
    });
  });
  app.get("/api/audit", requireAuth, (_req, res) => res.json(db.prepare("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200").all()));
  app.get("/api/consistency", requireAuth, (_req, res) => res.json(runConsistency(db)));

  app.get("/api/ai/settings", requireAuth, (req, res) => {
    const settings = db.prepare("SELECT provider, base_url, model, CASE WHEN api_key='' THEN 0 ELSE 1 END AS has_api_key, updated_at FROM ai_settings WHERE username=?").get(actor(req));
    res.json(settings ?? { provider: "自定义兼容接口", base_url: "", model: "", has_api_key: 0 });
  });
  app.put("/api/ai/settings", requireAuth, (req, res) => {
    const existing = db.prepare("SELECT api_key FROM ai_settings WHERE username=?").get(actor(req)) as { api_key: string } | undefined;
    const apiKey = String(req.body.api_key ?? "").trim() || existing?.api_key || "";
    db.prepare("INSERT INTO ai_settings (username,provider,base_url,api_key,model,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(username) DO UPDATE SET provider=excluded.provider,base_url=excluded.base_url,api_key=excluded.api_key,model=excluded.model,updated_at=excluded.updated_at")
      .run(actor(req), String(req.body.provider ?? "自定义兼容接口"), String(req.body.base_url ?? "").replace(/\/$/, ""), apiKey, String(req.body.model ?? ""), now());
    audit(db, actor(req), "update", "ai_settings", actor(req), "success", { provider: req.body.provider, base_url: req.body.base_url, model: req.body.model, has_api_key: Boolean(apiKey) });
    res.json({ ok: true, has_api_key: Boolean(apiKey) });
  });
  app.post("/api/ai/test-network", requireAuth, async (req, res) => {
    const settings = db.prepare("SELECT * FROM ai_settings WHERE username=?").get(actor(req)) as { base_url: string; api_key: string; model: string } | undefined;
    if (!settings?.base_url || !settings.api_key) return res.status(400).json({ error: "请先保存接口地址和 API 密钥" });
    try {
      const response = await fetch(`${settings.base_url}/chat/completions`, { method: "POST", headers: { Authorization: `Bearer ${settings.api_key}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: settings.model, messages: [{ role: "user", content: "ping" }], max_tokens: 1 }), signal: AbortSignal.timeout(12_000) });
      if (!response.ok) throw new Error(`服务返回 ${response.status}`);
      audit(db, actor(req), "test", "ai_network", actor(req), "success", { base_url: settings.base_url, model: settings.model });
      res.json({ ok: true, message: "接口连通，已验证所选模型。" });
    } catch (error) {
      audit(db, actor(req), "test", "ai_network", actor(req), "failed", { message: (error as Error).message });
      res.status(400).json({ error: `接口连通失败：${(error as Error).message}` });
    }
  });
  app.get("/api/ai/messages", requireAuth, (req, res) => {
    res.json(db.prepare("SELECT role, content, created_at FROM ai_chat_messages WHERE username=? ORDER BY created_at DESC LIMIT 80").all(actor(req)).reverse());
  });
  app.delete("/api/ai/messages", requireAuth, (req, res) => {
    db.prepare("DELETE FROM ai_chat_messages WHERE username=?").run(actor(req));
    audit(db, actor(req), "reset", "ai_context", actor(req));
    res.json({ ok: true });
  });
  app.post("/api/ai/query", requireAuth, (req, res) => {
    const text = String(req.body.message ?? "");
    const draft = text.includes("采购") && text.includes("草稿") ? { type: "purchase_order", source_type: "经营备货", items: [] } : text.includes("销售") && text.includes("草稿") ? { type: "sales_order", items: [] } : null;
    const count = (db.prepare("SELECT COUNT(*) AS count FROM ai_chat_messages WHERE username=?").get(actor(req)) as { count: number }).count;
    if (count >= 80) return res.status(409).json({ error: "当前对话上下文已接近上限，请先重置对话后继续。" });
    const tools = runLocalAiTools(db, text);
    const answer = draft ? `${buildLocalAiAnswer(text, tools)}\n已生成草稿，请在正式表单中检查后保存。` : buildLocalAiAnswer(text, tools);
    db.prepare("INSERT INTO ai_chat_messages VALUES (?,?,?,?,?)").run(id("aim"), actor(req), "user", text, now());
    db.prepare("INSERT INTO ai_chat_messages VALUES (?,?,?,?,?)").run(id("aim"), actor(req), "assistant", answer, now());
    audit(db, actor(req), "ai_query", "ai", null, "success", { text, tools: tools.map((tool) => tool.code) });
    res.json({
      answer,
      tools,
      references: tools.flatMap((tool) => Array.isArray(tool.rows) ? tool.rows : [tool.rows]),
      tool_catalog: aiToolCatalog,
      draft,
      context_count: count + 2
    });
  });

  app.post("/api/import/preview", requireAuth, upload.single("file"), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "缺少文件" });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(req.file.buffer as any);
    const first = workbook.worksheets[0];
    const headers = (first.getRow(1).values as unknown[]).slice(1).map((value) => String(value ?? ""));
    const rows: Row[] = [];
    first.eachRow((row, rowNumber) => {
      if (rowNumber === 1 || rows.length >= 100) return;
      const values = (row.values as unknown[]).slice(1);
      rows.push(Object.fromEntries(headers.map((header, index) => [header || `列${index + 1}`, values[index] ?? ""])));
    });
    const hash = crypto.createHash("sha256").update(req.file.buffer).digest("hex");
    audit(db, actor(req), "preview", "import", null, "success", { file: req.file.originalname });
    res.json({ fileName: req.file.originalname, hash, rows, fields: rows[0] ? Object.keys(rows[0] as Row) : [] });
  });
  app.post("/api/import/commit", requireAuth, (req, res) => {
    const rows = req.body.rows ?? [];
    const target = String(req.body.target_module ?? "");
    const hash = String(req.body.hash ?? crypto.randomUUID());
    const batchId = id("imp");
    const result = { success: 0, failed: 0, errors: [] as unknown[] };
    const tx = db.transaction(() => {
      for (const row of rows) {
        try {
          if (target === "categories") {
            db.prepare("INSERT INTO categories VALUES (?,?,?,?,?,?,?,?)").run(id("cat"), row.code, row.name, row.description ?? "", 1, 99, now(), now());
          } else {
            throw new Error("当前提交导入仅启用类别示例，其他模块先使用预览校验框架");
          }
          result.success++;
        } catch (error) {
          result.failed++;
          result.errors.push({ row, error: (error as Error).message });
        }
      }
      db.prepare("INSERT INTO import_batches VALUES (?,?,?,?,?,?,?)").run(batchId, req.body.file_name ?? "unknown", hash, target, result.failed ? "部分失败" : "成功", JSON.stringify(result), now());
      audit(db, actor(req), "commit", "import", batchId, result.failed ? "partial" : "success", result);
    });
    try { tx(); res.json({ id: batchId, ...result }); } catch (error) { res.status(409).json({ error: (error as Error).message }); }
  });
  app.get("/api/export/:entity.csv", requireAuth, (req, res) => {
    const allowed: Record<string, string> = { inventory: "SELECT * FROM inventory_ledger", audit: "SELECT * FROM audit_logs", purchases: "SELECT * FROM purchase_orders", sales: "SELECT * FROM sales_orders" };
    const sql = allowed[req.params.entity];
    if (!sql) return res.status(404).json({ error: "不支持导出" });
    const rows = db.prepare(sql).all() as Row[];
    const columns = Object.keys(rows[0] ?? {});
    const escape = (value: unknown) => `"${String(value ?? "").replaceAll("\"", "\"\"")}"`;
    const csv = [columns.map(escape).join(","), ...rows.map((row) => columns.map((column) => escape(row[column])).join(","))].join("\n");
    audit(db, actor(req), "export", req.params.entity, null, "success", { rows: rows.length });
    res.header("Content-Type", "text/csv; charset=utf-8").send(`\uFEFF${csv}`);
  });

  const webDist = path.join(root, "dist/web");
  if (fs.existsSync(path.join(webDist, "index.html"))) {
    app.use(express.static(webDist));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api")) return next();
      res.sendFile(path.join(webDist, "index.html"));
    });
  }

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => res.status(500).json({ error: err.message }));
  return app;
}

function runConsistency(db: Db) {
  const errors: string[] = [];
  const warnings: string[] = [];
  const dupes = [
    ["purchase_orders", "order_no"], ["goods_receipts", "receipt_no"], ["sales_orders", "order_no"],
    ["production_tasks", "task_no"], ["production_batches", "batch_no"], ["delivery_orders", "delivery_no"]
  ];
  for (const [table, column] of dupes) {
    const found = db.prepare(`SELECT ${column}, COUNT(*) AS c FROM ${table} GROUP BY ${column} HAVING c>1`).all() as { [k: string]: unknown; c: number }[];
    for (const row of found) errors.push(`${table}.${column} 重复：${String(row[column])}`);
  }
  const negative = db.prepare(`
    SELECT material_id, SUM(CASE WHEN direction='in' THEN CAST(base_qty AS REAL) ELSE -CAST(base_qty AS REAL) END) AS qty
    FROM inventory_ledger WHERE voided=0 GROUP BY material_id HAVING qty < -0.0001
  `).all() as Row[];
  for (const row of negative) errors.push(`库存为负：${row.material_id}/${row.qty}`);
  const overPaid = db.prepare("SELECT po.order_no FROM purchase_orders po WHERE (SELECT COALESCE(SUM(CAST(amount AS REAL)),0) FROM purchase_payments pp WHERE pp.voided=0 AND pp.purchase_order_id=po.id) > CAST(po.total_amount AS REAL)+0.0001").all() as Row[];
  for (const row of overPaid) errors.push(`采购付款超额：${row.order_no}`);
  const overReceived = db.prepare("SELECT so.order_no FROM sales_orders so WHERE (SELECT COALESCE(SUM(CAST(amount AS REAL)),0) FROM sales_receipts sr WHERE sr.voided=0 AND sr.sales_order_id=so.id) > CAST(so.total_amount AS REAL)+0.0001").all() as Row[];
  for (const row of overReceived) errors.push(`销售收款超额：${row.order_no}`);
  const lonelyLedger = db.prepare("SELECT flow_no FROM inventory_ledger WHERE source_type='delivery_order' AND source_id NOT IN (SELECT id FROM delivery_orders)").all() as Row[];
  for (const row of lonelyLedger) errors.push(`孤立库存流水：${row.flow_no}`);
  if ((db.prepare("SELECT COUNT(*) AS c FROM audit_logs").get() as { c: number }).c === 0) warnings.push("尚无审计日志");
  return { errors, warnings, checkedAt: now() };
}

if (process.argv.includes("--audit-only")) {
  const db = openDb();
  console.log(JSON.stringify(runConsistency(db), null, 2));
  process.exit(runConsistency(db).errors.length ? 1 : 0);
}
if (process.argv.includes("--seed-only")) {
  openDb();
  console.log(`Seeded ${dbPath}`);
  process.exit(0);
}
if (process.argv[1]?.endsWith("apps/api/src/server.ts") || process.argv[1]?.endsWith("dist/api/src/server.js") || process.argv[1]?.endsWith("dist/api/server.js")) {
  buildApp().listen(port, () => console.log(`API listening on http://localhost:${port}`));
}

export { buildApp, openDb, runConsistency };
