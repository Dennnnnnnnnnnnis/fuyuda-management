const path = require("node:path");
const crypto = require("node:crypto");
const Database = require("better-sqlite3");

const root = process.cwd();
const dbFile = (process.env.DATABASE_URL || "file:./data/fuyuda.sqlite").replace("file:", "");
const dbPath = path.isAbsolute(dbFile) ? dbFile : path.join(root, dbFile);
const db = new Database(dbPath);
db.pragma("foreign_keys = ON");

const now = new Date().toISOString();
const id = (prefix) => `${prefix}_${crypto.randomUUID()}`;

const ids = {
  catRaw: "cat_demo_raw",
  catWip: "cat_demo_wip",
  catFin: "cat_demo_fin",
  kg: "unit_demo_kg",
  ton: "unit_demo_t",
  liter: "unit_demo_l",
  raw: "mat_demo_raw",
  wip: "mat_demo_wip",
  oil: "mat_demo_oil",
  supplier: "par_demo_supplier",
  customer: "par_demo_customer",
  po: "po_demo_001",
  poi: "poi_demo_001",
  gr: "grn_demo_001",
  pay: "pay_demo_001",
  so: "so_demo_001",
  soi: "soi_demo_001",
  task: "mo_demo_001",
  batch: "pb_demo_001",
  delivery: "do_demo_001",
  receipt: "rec_demo_001"
};

const tx = db.transaction(() => {
  for (const table of [
    "ai_chat_messages", "ai_settings", "inventory_ledger", "delivery_orders", "sales_receipts",
    "production_batches", "production_tasks", "goods_receipts", "purchase_payments", "purchase_items",
    "purchase_orders", "sales_items", "sales_orders", "unit_conversions", "materials", "partners",
    "categories", "units", "audit_logs", "import_batches"
  ]) db.prepare(`DELETE FROM ${table}`).run();

  db.prepare("INSERT INTO categories VALUES (?,?,?,?,?,?,?,?)").run(ids.catRaw, "RAW", "原材料", "采购、生产投入和原料库存监管使用", 1, 1, now, now);
  db.prepare("INSERT INTO categories VALUES (?,?,?,?,?,?,?,?)").run(ids.catWip, "WIP", "半成品", "过程品或待进一步加工物料", 1, 2, now, now);
  db.prepare("INSERT INTO categories VALUES (?,?,?,?,?,?,?,?)").run(ids.catFin, "FIN", "成品", "销售交付和成品库存监管使用", 1, 3, now, now);

  db.prepare("INSERT INTO units VALUES (?,?,?,?,?,?,?)").run(ids.kg, "公斤", "kg", "重量", 1, now, now);
  db.prepare("INSERT INTO units VALUES (?,?,?,?,?,?,?)").run(ids.ton, "吨", "t", "重量", 1, now, now);
  db.prepare("INSERT INTO units VALUES (?,?,?,?,?,?,?)").run(ids.liter, "升", "L", "容量", 1, now, now);
  db.prepare("INSERT INTO unit_conversions VALUES (?,?,?,?,?,?,?)").run(id("conv"), null, ids.ton, ids.kg, "1000", 3, 1);

  db.prepare("INSERT INTO materials VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(ids.raw, "RAW-RAPESEED", "油菜籽", ids.catRaw, "散装原料", ids.kg, "500", 1, "演示原材料", now, now);
  db.prepare("INSERT INTO materials VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(ids.wip, "WIP-CRUDE-OIL", "毛油", ids.catWip, "压榨后待精炼", ids.kg, "200", 1, "演示半成品", now, now);
  db.prepare("INSERT INTO materials VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(ids.oil, "FIN-RAPESEED-OIL", "菜籽油", ids.catFin, "桶装/散装成品", ids.liter, "100", 1, "演示成品", now, now);

  db.prepare("INSERT INTO partners VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(ids.supplier, "supplier", "SUP-DEMO-001", "本地油菜籽供应商", "张经理", "13800000000", "本地", "原材料", 1, "演示供应商", now, now);
  db.prepare("INSERT INTO partners VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(ids.customer, "customer", "CUS-DEMO-001", "社区团购客户", "李经理", "13900000000", "本地", null, 1, "演示客户", now, now);

  db.prepare("INSERT INTO purchase_orders VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(ids.po, "PO-20260817-001", "经营备货", null, ids.supplier, "2026-08-17", "2026-08-19", "已确认", "部分到货", "部分付款", "4800.00", "演示采购订单", now, now);
  db.prepare("INSERT INTO purchase_items VALUES (?,?,?,?,?,?,?,?)").run(ids.poi, ids.po, ids.raw, "1000", ids.kg, "1000.000", "4.80", "4800.00");
  db.prepare("INSERT INTO goods_receipts VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(ids.gr, "GRN-20260817-001", ids.po, ids.supplier, ids.raw, "RAW-DEMO-001", "800", ids.kg, "800.000", "2026-08-17", "采购入库", "演示到货入库", 0, now);
  db.prepare("INSERT INTO purchase_payments VALUES (?,?,?,?,?,?,?,?,?,?)").run(ids.pay, "PAY-20260817-001", ids.po, "2000.00", "2026-08-17", "转账", "DEMO-PAY-001", "演示采购付款", 0, now);

  db.prepare("INSERT INTO sales_orders VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").run(ids.so, "SO-20260817-001", ids.customer, "2026-08-17", "2026-08-21", "已确认", "已完成", "部分发货", "部分收款", "4800.00", "演示销售订单", now, now);
  db.prepare("INSERT INTO sales_items VALUES (?,?,?,?,?,?,?,?)").run(ids.soi, ids.so, ids.oil, "300", ids.liter, "300.000", "16.00", "4800.00");

  db.prepare("INSERT INTO production_tasks VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(ids.task, "MO-20260817-001", ids.so, "销售驱动", ids.oil, "300", ids.liter, "300.000", "2026-08-17", "已完成", "演示生产计划", now, now, JSON.stringify([{ material_id: ids.raw, qty: "500", unit_id: ids.kg }]));
  db.prepare("INSERT INTO production_batches VALUES (?,?,?,?,?,?,?,?,?)").run(ids.batch, "PB-20260817-001", ids.task, "2026-08-17", JSON.stringify([{ material_id: ids.raw, qty: "500", unit_id: ids.kg }]), JSON.stringify([{ material_id: ids.wip, qty: "320", unit_id: ids.kg, output_type: "半成品" }, { material_id: ids.oil, qty: "280", unit_id: ids.liter, output_type: "成品" }]), "演示生产批次", 0, now);
  db.prepare("INSERT INTO delivery_orders VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(ids.delivery, "DO-20260817-001", ids.so, ids.oil, "PB-20260817-001", "120", ids.liter, "120.000", "2026-08-18", 0, now);
  db.prepare("INSERT INTO sales_receipts VALUES (?,?,?,?,?,?,?,?,?,?)").run(ids.receipt, "REC-20260818-001", ids.so, "2000.00", "2026-08-18", "转账", "DEMO-REC-001", "演示销售收款", 0, now);

  const ledgerRows = [
    ["采购入库", "goods_receipt", ids.gr, ids.raw, "RAW-DEMO-001", "in", "800", ids.kg, "800.000", "2026-08-17", "演示原料入库"],
    ["生产领料出库", "production_batch", ids.batch, ids.raw, "总量领用", "out", "500", ids.kg, "500.000", "2026-08-17", "演示生产领料"],
    ["生产半成品入库", "production_batch", ids.batch, ids.wip, "PB-20260817-001-WIP", "in", "320", ids.kg, "320.000", "2026-08-17", "演示半成品入库"],
    ["生产成品入库", "production_batch", ids.batch, ids.oil, "PB-20260817-001", "in", "280", ids.liter, "280.000", "2026-08-17", "演示成品入库"],
    ["销售出库", "delivery_order", ids.delivery, ids.oil, "PB-20260817-001", "out", "120", ids.liter, "120.000", "2026-08-18", "演示销售交付"]
  ];
  ledgerRows.forEach((row, index) => {
    db.prepare("INSERT INTO inventory_ledger VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id("flow"), `STK-20260817-${String(index + 1).padStart(3, "0")}`, ...row, 0, now);
  });

  db.prepare("INSERT INTO audit_logs VALUES (?,?,?,?,?,?,?,?)").run(id("aud"), "system", "reset_demo_data", "database", null, "success", "保留轻量演示数据，清理测试痕迹", now);
});

tx();
console.log(`Reset demo data in ${dbPath}`);
