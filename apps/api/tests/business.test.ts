import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, beforeEach } from "vitest";
import request from "supertest";

process.env.DATABASE_URL = "file:./data/test.sqlite";
process.env.ADMIN_INITIAL_PASSWORD = "test-password";
process.env.JWT_SECRET = "test-secret";

const dbPath = path.join(process.cwd(), "data/test.sqlite");

describe("富渔达核心业务闭环", () => {
  beforeEach(() => {
    fs.rmSync(dbPath, { force: true });
  });

  it("登录后跑通采购入库、付款、销售、生产、出库、收款和一致性审计", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const supplier = boot.partners.find((p: any) => p.type === "supplier");
    const customer = boot.partners.find((p: any) => p.type === "customer");
    const raw = boot.materials.find((m: any) => m.category_name === "原材料");
    const product = boot.materials.find((m: any) => m.category_name === "成品");
    const ton = boot.units.find((u: any) => u.symbol === "t");
    const liter = boot.units.find((u: any) => u.symbol === "L");

    const po = (await agent.post("/api/purchase-orders").send({
      supplier_id: supplier.id,
      source_type: "经营备货",
      order_date: "2026-08-16",
      items: [{ material_id: raw.id, qty: "1", unit_id: ton.id, price: "4800" }]
    }).expect(201)).body;
    const grnResponse = await agent.post("/api/goods-receipts").send({
      purchase_order_id: po.id,
      supplier_id: supplier.id,
      material_id: raw.id,
      batch_no: "TEST-RAW-B01",
      qty: "1000",
      unit_id: raw.base_unit_id,
      receipt_date: "2026-08-16"
    });
    expect(grnResponse.status, JSON.stringify(grnResponse.body)).toBe(201);
    await agent.post("/api/purchase-payments").send({ purchase_order_id: po.id, amount: "4800", paid_date: "2026-08-16", method: "转账", remark: "全额付款" }).expect(201);
    const payment = (await agent.get("/api/purchase-payments").expect(200)).body.find((row: any) => row.order_no === po.order_no);
    expect(payment.remark).toBe("全额付款");

    const so = (await agent.post("/api/sales-orders").send({
      customer_id: customer.id,
      order_date: "2026-08-16",
      items: [{ material_id: product.id, qty: "200", unit_id: liter.id, price: "16" }]
    }).expect(201)).body;
    let saleDetail = (await agent.get("/api/sales-orders").expect(200)).body.find((row: any) => row.id === so.id);
    expect(saleDetail.material_name).toBe(product.name);
    expect(saleDetail.order_qty).toBe(200);
    expect(saleDetail.price).toBe(16);
    const task = (await agent.post("/api/production-tasks").send({
      sales_order_id: so.id,
      production_type: "销售驱动",
      product_id: product.id,
      plan_qty: "200",
      unit_id: liter.id,
      plan_date: "2026-08-16"
    }).expect(201)).body;
    await agent.post("/api/production-batches").send({
      task_id: task.id,
      production_date: "2026-08-16",
      inputs: [{ material_id: raw.id, batch_no: "TEST-RAW-B01", qty: "300", unit_id: raw.base_unit_id }],
      outputs: [{ material_id: product.id, batch_no: "TEST-OIL-B01", qty: "200", unit_id: liter.id, output_type: "成品" }]
    }).expect(201);
    saleDetail = (await agent.get("/api/sales-orders").expect(200)).body.find((row: any) => row.id === so.id);
    expect(saleDetail.planned_qty).toBe(200);
    expect(saleDetail.produced_qty).toBe(200);
    expect(saleDetail.remaining_plan_qty).toBe(0);
    await agent.post("/api/delivery-orders").send({ sales_order_id: so.id, material_id: product.id, batch_no: "TEST-OIL-B01", qty: "200", unit_id: liter.id, delivery_date: "2026-08-16" }).expect(201);
    await agent.post("/api/sales-receipts").send({ sales_order_id: so.id, amount: "3200", received_date: "2026-08-16", method: "转账" }).expect(201);

    const consistency = (await agent.get("/api/consistency").expect(200)).body;
    expect(consistency.errors).toEqual([]);
    const inventory = (await agent.get("/api/inventory").expect(200)).body;
    expect(inventory.length).toBeGreaterThan(0);
  });

  it("可从简洁表单新增基础资料并保留默认启用状态", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const created = await agent.post("/api/categories").send({ code: "TEST-BY-001", name: "测试副产品", sort_order: 3 }).expect(201);
    expect(created.body.enabled).toBe(1);
    const categories = await agent.get("/api/categories").expect(200);
    expect(categories.body.some((row: any) => row.code === "TEST-BY-001" && row.enabled === 1)).toBe(true);
    const normalized = await agent.post("/api/categories/normalize").expect(200);
    expect(normalized.body.deleted).toContain("测试副产品");
    const afterNormalize = await agent.get("/api/categories").expect(200);
    expect(afterNormalize.body.map((row: any) => row.name)).toEqual(["原材料", "半成品", "成品"]);
  });

  it("类别可编辑删除，生产计划可保存计划原材料和日期", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const category = (await agent.post("/api/categories").send({ code: "TEST-BY-002", name: "测试类别" }).expect(201)).body;
    const updated = await agent.put(`/api/categories/${category.id}`).send({ name: "测试类别已编辑", description: "回归测试" }).expect(200);
    expect(updated.body.name).toBe("测试类别已编辑");
    await agent.delete(`/api/categories/${category.id}`).expect(200);
    const deleted = (await agent.get("/api/categories").expect(200)).body.find((row: any) => row.id === category.id);
    expect(deleted).toBeUndefined();
    const rawCategory = (await agent.get("/api/categories").expect(200)).body.find((row: any) => row.code === "RAW");
    await agent.delete(`/api/categories/${rawCategory.id}`).expect(400);

    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const raw = boot.materials.find((m: any) => m.category_name === "原材料");
    const product = boot.materials.find((m: any) => m.category_name === "成品");
    const liter = boot.units.find((u: any) => u.symbol === "L");
    const task = (await agent.post("/api/production-tasks").send({ product_id: product.id, plan_qty: "20", unit_id: liter.id, plan_date: "2026-08-16", planned_inputs: [{ material_id: raw.id, qty: "40", unit_id: raw.base_unit_id }] }).expect(201)).body;
    expect(JSON.parse(task.planned_inputs_json)).toEqual([{ material_id: raw.id, qty: "40", unit_id: raw.base_unit_id }]);
  });

  it("物料档案编辑可修改新增时录入的类型、库存单位、规格和预警值", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const rawCategory = boot.categories.find((c: any) => c.name === "原材料");
    const wipCategory = boot.categories.find((c: any) => c.name === "半成品");
    const kg = boot.units.find((u: any) => u.symbol === "kg");
    const liter = boot.units.find((u: any) => u.symbol === "L");
    const material = (await agent.post("/api/materials").send({ name: "测试可编辑物料", category_id: rawCategory.id, base_unit_id: kg.id, spec: "散装", warning_qty: "10" }).expect(201)).body;
    await agent.put(`/api/materials/${material.id}`).send({ name: "测试可编辑物料-已改", category_id: wipCategory.id, base_unit_id: liter.id, spec: "过程品", warning_qty: "20", enabled: 0, remark: "编辑物料档案" }).expect(200);
    const updated = (await agent.get("/api/bootstrap").expect(200)).body.materials.find((row: any) => row.id === material.id);
    expect(updated.name).toBe("测试可编辑物料-已改");
    expect(updated.category_id).toBe(wipCategory.id);
    expect(updated.base_unit_id).toBe(liter.id);
    expect(updated.spec).toBe("过程品");
    expect(updated.warning_qty).toBe("20");
    expect(updated.enabled).toBe(0);
  });

  it("基础资料未引用可物理删除，已引用资料会阻止删除", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const rawCategory = boot.categories.find((c: any) => c.name === "原材料");
    const kg = boot.units.find((u: any) => u.symbol === "kg");
    const unusedUnit = (await agent.post("/api/units").send({ name: "临时单位", unit_group: "自定义" }).expect(201)).body;
    const unusedMaterial = (await agent.post("/api/materials").send({ name: "临时物料", category_id: rawCategory.id, base_unit_id: kg.id, warning_qty: "0" }).expect(201)).body;
    const unusedPartner = (await agent.post("/api/partners").send({ type: "supplier", name: "临时供应商" }).expect(201)).body;

    await agent.delete(`/api/units/${unusedUnit.id}`).expect(200);
    await agent.delete(`/api/materials/${unusedMaterial.id}`).expect(200);
    await agent.delete(`/api/partners/${unusedPartner.id}`).expect(200);
    const afterDelete = (await agent.get("/api/bootstrap").expect(200)).body;
    expect(afterDelete.units.some((row: any) => row.id === unusedUnit.id)).toBe(false);
    expect(afterDelete.materials.some((row: any) => row.id === unusedMaterial.id)).toBe(false);
    expect(afterDelete.partners.some((row: any) => row.id === unusedPartner.id)).toBe(false);

    const referencedUnitDelete = await agent.delete(`/api/units/${kg.id}`);
    expect(referencedUnitDelete.status).toBe(409);
    expect(referencedUnitDelete.body.error).toContain("不能直接删除");
  });

  it("数值输入必须阻止负数、零数量和零金额", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const raw = boot.materials.find((m: any) => m.category_name === "原材料");
    const supplier = boot.partners.find((p: any) => p.type === "supplier");
    const materialResponse = await agent.post("/api/materials").send({ name: "负数预警物料", category_id: raw.category_id, base_unit_id: raw.base_unit_id, warning_qty: "-1" });
    expect(materialResponse.status).toBe(400);
    expect(materialResponse.body.error).toContain("库存预警值不能为负数");

    const purchaseResponse = await agent.post("/api/purchase-orders").send({ supplier_id: supplier.id, source_type: "经营备货", order_date: "2026-08-17", items: [{ material_id: raw.id, qty: "-2", unit_id: raw.base_unit_id, price: "10" }] });
    expect(purchaseResponse.status).toBe(400);
    expect(purchaseResponse.body.error).toContain("采购数量必须是大于 0 的数字");

    const purchase = (await agent.post("/api/purchase-orders").send({ supplier_id: supplier.id, source_type: "经营备货", order_date: "2026-08-17", items: [{ material_id: raw.id, qty: "2", unit_id: raw.base_unit_id, price: "10" }] }).expect(201)).body;
    const paymentResponse = await agent.post("/api/purchase-payments").send({ purchase_order_id: purchase.id, amount: "0", paid_date: "2026-08-17" });
    expect(paymentResponse.status).toBe(400);
    expect(paymentResponse.body.error).toContain("付款金额必须是大于 0 的数字");
  });

  it("保存双向单位换算，分批付款状态和 AI 对话上下文", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const raw = boot.materials.find((m: any) => m.category_name === "原材料");
    const supplier = boot.partners.find((p: any) => p.type === "supplier");
    const barrel = (await agent.post("/api/units").send({ name: "测试桶", unit_group: "自定义" }).expect(201)).body;
    expect(barrel.symbol).toBe("测试桶");
    await agent.post("/api/unit-conversions").send({ from_unit_id: barrel.id, to_unit_id: raw.base_unit_id, from_qty: "1", to_qty: "20" }).expect(201);
    const conversions = (await agent.get("/api/unit-conversions").expect(200)).body;
    expect(conversions.some((item: any) => item.from_unit_id === barrel.id && item.to_unit_id === raw.base_unit_id && item.factor === "20.000000000")).toBe(true);
    expect(conversions.some((item: any) => item.from_unit_id === raw.base_unit_id && item.to_unit_id === barrel.id && item.factor === "0.050000000")).toBe(true);
    const purchase = (await agent.post("/api/purchase-orders").send({ supplier_id: supplier.id, source_type: "经营备货", order_date: "2026-08-16", items: [{ material_id: raw.id, qty: "2", unit_id: barrel.id, price: "100" }] }).expect(201)).body;
    const payment = (await agent.post("/api/purchase-payments").send({ purchase_order_id: purchase.id, amount: "100", paid_date: "2026-08-16" }).expect(201)).body;
    let order = (await agent.get("/api/purchase-orders").expect(200)).body.find((item: any) => item.id === purchase.id);
    expect(order.payment_status).toBe("部分付款");
    expect(order.paid_amount).toBe(100);
    await agent.delete(`/api/purchase-payments/${payment.id}`).expect(200);
    order = (await agent.get("/api/purchase-orders").expect(200)).body.find((item: any) => item.id === purchase.id);
    expect(order.payment_status).toBe("未付款");
    expect((await agent.get("/api/purchase-payments").expect(200)).body.find((item: any) => item.id === payment.id)).toBeUndefined();
    await agent.put("/api/ai/settings").send({ provider: "DeepSeek", base_url: "https://api.deepseek.com", model: "deepseek-chat" }).expect(200);
    await agent.post("/api/ai/query").send({ message: "查询库存" }).expect(200);
    const messages = (await agent.get("/api/ai/messages").expect(200)).body;
    expect(messages).toHaveLength(2);
    await agent.delete("/api/ai/messages").expect(200);
    expect((await agent.get("/api/ai/messages").expect(200)).body).toEqual([]);
  });

  it("AI 查询先通过本地工具获取业务数据和分析口径", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const supplier = boot.partners.find((p: any) => p.type === "supplier");
    const raw = boot.materials.find((m: any) => m.category_name === "原材料");
    await agent.post("/api/goods-receipts").send({ supplier_id: supplier.id, material_id: raw.id, batch_no: "AI-RAW-001", qty: "500", unit_id: raw.base_unit_id, receipt_date: "2026-08-17", source_type: "期初/补录" }).expect(201);

    const response = await agent.post("/api/ai/query").send({ message: "分析一下库存趋势和采购未付款情况" }).expect(200);
    const toolCodes = response.body.tools.map((tool: any) => tool.code);
    expect(toolCodes).toContain("inventory_balance_summary");
    expect(toolCodes).toContain("trend_summary");
    expect(toolCodes).toContain("purchase_summary");
    expect(response.body.tool_catalog.some((tool: any) => tool.code === "trend_summary")).toBe(true);
    expect(response.body.answer).toContain("已按本地受控工具完成查询");
    const inventoryTool = response.body.tools.find((tool: any) => tool.code === "inventory_balance_summary");
    expect(inventoryTool.meta.business_rule).toContain("库存余额");
    expect(inventoryTool.rows.some((row: any) => row.material_name === raw.name && Number(row.balance) >= 500)).toBe(true);
  });

  it("单位换算关系可删除", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const kg = boot.units.find((u: any) => u.symbol === "kg");
    const liter = boot.units.find((u: any) => u.symbol === "L");
    await agent.post("/api/unit-conversions").send({ from_unit_id: liter.id, to_unit_id: kg.id, from_qty: "1", to_qty: "0.9" }).expect(201);
    const conversion = (await agent.get("/api/unit-conversions").expect(200)).body.find((row: any) => row.from_unit_id === liter.id && row.to_unit_id === kg.id);
    await agent.delete(`/api/unit-conversions/${conversion.id}`).expect(200);
    const conversions = (await agent.get("/api/unit-conversions").expect(200)).body;
    expect(conversions.some((row: any) => row.from_unit_id === liter.id && row.to_unit_id === kg.id)).toBe(false);
    expect(conversions.some((row: any) => row.from_unit_id === kg.id && row.to_unit_id === liter.id)).toBe(false);
  });

  it("到货入库可编辑并删除，采购到货状态与库存同步回滚", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const supplier = boot.partners.find((p: any) => p.type === "supplier");
    const raw = boot.materials.find((m: any) => m.category_name === "原材料");
    const po = (await agent.post("/api/purchase-orders").send({ supplier_id: supplier.id, source_type: "经营备货", order_date: "2026-08-16", items: [{ material_id: raw.id, qty: "1000", unit_id: raw.base_unit_id, price: "5" }] }).expect(201)).body;
    const receipt = (await agent.post("/api/goods-receipts").send({ purchase_order_id: po.id, supplier_id: supplier.id, material_id: raw.id, batch_no: "TEST-GR-EDIT", qty: "1000", unit_id: raw.base_unit_id, receipt_date: "2026-08-16" }).expect(201)).body;
    await agent.put(`/api/goods-receipts/${receipt.id}`).send({ qty: "900", unit_id: raw.base_unit_id, receipt_date: "2026-08-17", remark: "编辑入库数量" }).expect(200);
    let order = (await agent.get("/api/purchase-orders").expect(200)).body.find((row: any) => row.id === po.id);
    expect(order.arrival_status).toBe("部分到货");
    let inventory = (await agent.get("/api/inventory").expect(200)).body.find((row: any) => row.batch_no === "TEST-GR-EDIT");
    expect(inventory.base_qty).toBe(900);
    await agent.delete(`/api/goods-receipts/${receipt.id}`).expect(200);
    order = (await agent.get("/api/purchase-orders").expect(200)).body.find((row: any) => row.id === po.id);
    expect(order.arrival_status).toBe("未到货");
    expect((await agent.get("/api/goods-receipts").expect(200)).body.find((row: any) => row.id === receipt.id)).toBeUndefined();
    inventory = (await agent.get("/api/inventory").expect(200)).body.find((row: any) => row.batch_no === "TEST-GR-EDIT");
    expect(inventory).toBeUndefined();
  });

  it("采购订单编辑可修改新增时录入的物料、数量、单位和单价", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const supplier = boot.partners.find((p: any) => p.type === "supplier");
    const raw = boot.materials.find((m: any) => m.category_name === "原材料");
    const kg = boot.units.find((u: any) => u.symbol === "kg");
    const po = (await agent.post("/api/purchase-orders").send({ supplier_id: supplier.id, source_type: "经营备货", order_date: "2026-08-17", items: [{ material_id: raw.id, qty: "100", unit_id: raw.base_unit_id, price: "4.5" }] }).expect(201)).body;
    await agent.put(`/api/purchase-orders/${po.id}`).send({ supplier_id: supplier.id, source_type: "经营备货", order_date: "2026-08-18", expected_date: "2026-08-20", remark: "编辑采购明细", items: [{ material_id: raw.id, qty: "120", unit_id: kg.id, price: "5" }] }).expect(200);
    const order = (await agent.get("/api/purchase-orders").expect(200)).body.find((row: any) => row.id === po.id);
    expect(order.order_date).toBe("2026-08-18");
    expect(order.material_id).toBe(raw.id);
    expect(order.order_qty).toBe(120);
    expect(order.price).toBe(5);
    expect(order.total_amount).toBe("600.00");
  });

  it("销售订单可编辑并在无关联业务时删除", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const customer = boot.partners.find((p: any) => p.type === "customer");
    const product = boot.materials.find((m: any) => m.category_name === "成品");
    const wip = boot.materials.find((m: any) => m.category_name === "半成品") ?? product;
    const liter = boot.units.find((u: any) => u.symbol === "L");
    const so = (await agent.post("/api/sales-orders").send({ customer_id: customer.id, order_date: "2026-08-16", items: [{ material_id: product.id, qty: "10", unit_id: liter.id, price: "16" }] }).expect(201)).body;
    await agent.put(`/api/sales-orders/${so.id}`).send({ customer_id: customer.id, order_date: "2026-08-17", expected_date: "2026-08-20", remark: "编辑销售订单", items: [{ material_id: wip.id, qty: "12", unit_id: liter.id, price: "18" }] }).expect(200);
    let order = (await agent.get("/api/sales-orders").expect(200)).body.find((row: any) => row.id === so.id);
    expect(order.order_date).toBe("2026-08-17");
    expect(order.material_id).toBe(wip.id);
    expect(order.order_qty).toBe(12);
    expect(order.price).toBe(18);
    expect(order.total_amount).toBe("216.00");
    await agent.delete(`/api/sales-orders/${so.id}`).expect(200);
    order = (await agent.get("/api/sales-orders").expect(200)).body.find((row: any) => row.id === so.id);
    expect(order).toBeUndefined();
  });

  it("生产计划可编辑并在无批次时删除，销售生产状态同步重算", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const customer = boot.partners.find((p: any) => p.type === "customer");
    const raw = boot.materials.find((m: any) => m.category_name === "原材料");
    const product = boot.materials.find((m: any) => m.category_name === "成品");
    const liter = boot.units.find((u: any) => u.symbol === "L");
    const so = (await agent.post("/api/sales-orders").send({ customer_id: customer.id, order_date: "2026-08-16", items: [{ material_id: product.id, qty: "30", unit_id: liter.id, price: "16" }] }).expect(201)).body;
    const task = (await agent.post("/api/production-tasks").send({ sales_order_id: so.id, production_type: "销售驱动", product_id: product.id, plan_qty: "30", unit_id: liter.id, plan_date: "2026-08-16", planned_inputs: [{ material_id: raw.id, qty: "60", unit_id: raw.base_unit_id }] }).expect(201)).body;
    await agent.put(`/api/production-tasks/${task.id}`).send({ sales_order_id: so.id, production_type: "销售驱动", product_id: product.id, plan_qty: "35", unit_id: liter.id, plan_date: "2026-08-17", planned_inputs: [{ material_id: raw.id, qty: "70", unit_id: raw.base_unit_id }] }).expect(200);
    let updatedTask = (await agent.get("/api/production-tasks").expect(200)).body.find((row: any) => row.id === task.id);
    expect(updatedTask.plan_qty).toBe("35");
    await agent.delete(`/api/production-tasks/${task.id}`).expect(200);
    updatedTask = (await agent.get("/api/production-tasks").expect(200)).body.find((row: any) => row.id === task.id);
    expect(updatedTask).toBeUndefined();
    const sale = (await agent.get("/api/sales-orders").expect(200)).body.find((row: any) => row.id === so.id);
    expect(sale.production_status).toBe("未安排");
  });

  it("生产计划和生产批次列表返回中文可读的原料、投入产出和待生产摘要", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const raw = boot.materials.find((m: any) => m.category_name === "原材料");
    const product = boot.materials.find((m: any) => m.category_name === "成品");
    const liter = boot.units.find((u: any) => u.symbol === "L");
    await agent.post("/api/goods-receipts").send({ material_id: raw.id, batch_no: "TEST-SUMMARY-RAW", qty: "500", unit_id: raw.base_unit_id, receipt_date: "2026-08-17", source_type: "期初/补录" }).expect(201);
    const task = (await agent.post("/api/production-tasks").send({ production_type: "库存备货", product_id: product.id, plan_qty: "100", unit_id: liter.id, plan_date: "2026-08-17", planned_inputs: [{ material_id: raw.id, qty: "200", unit_id: raw.base_unit_id }] }).expect(201)).body;
    await agent.post("/api/production-batches").send({ task_id: task.id, production_date: "2026-08-17", inputs: [{ material_id: raw.id, qty: "50", unit_id: raw.base_unit_id }], outputs: [{ material_id: product.id, qty: "25", unit_id: liter.id, output_type: "成品" }] }).expect(201);
    const taskRow = (await agent.get("/api/production-tasks").expect(200)).body.find((row: any) => row.id === task.id);
    expect(taskRow.planned_input_summary).toContain("油菜籽 200");
    expect(taskRow.produced_qty).toBe(25);
    expect(taskRow.remaining_production_qty).toBe(75);
    const batchRow = (await agent.get("/api/production-batches").expect(200)).body.find((row: any) => row.task_id === task.id);
    expect(batchRow.input_summary).toContain("油菜籽 50");
    expect(batchRow.output_summary).toContain("成品");
    expect(batchRow.output_summary).toContain("菜籽油 25");
  });

  it("生产批次可编辑并删除，原料出库与成品入库流水同步回滚", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const supplier = boot.partners.find((p: any) => p.type === "supplier");
    const raw = boot.materials.find((m: any) => m.category_name === "原材料");
    const product = boot.materials.find((m: any) => m.category_name === "成品");
    const wip = boot.materials.find((m: any) => m.category_name === "半成品") ?? product;
    const liter = boot.units.find((u: any) => u.symbol === "L");
    await agent.post("/api/goods-receipts").send({ supplier_id: supplier.id, material_id: raw.id, batch_no: "TEST-PB-RAW", qty: "500", unit_id: raw.base_unit_id, receipt_date: "2026-08-16", source_type: "期初/补录" }).expect(201);
    const task = (await agent.post("/api/production-tasks").send({ production_type: "库存备货", product_id: product.id, plan_qty: "100", unit_id: liter.id, plan_date: "2026-08-16" }).expect(201)).body;
    const batch = (await agent.post("/api/production-batches").send({ task_id: task.id, production_date: "2026-08-16", inputs: [{ material_id: raw.id, batch_no: "TEST-PB-RAW", qty: "200", unit_id: raw.base_unit_id }], outputs: [{ material_id: product.id, batch_no: "TEST-PB-OIL", qty: "100", unit_id: liter.id, output_type: "成品" }] }).expect(201)).body;
    await agent.put(`/api/production-batches/${batch.id}`).send({ task_id: task.id, production_date: "2026-08-17", loss_note: "测试编辑备注", inputs: [{ material_id: raw.id, qty: "180", unit_id: raw.base_unit_id }], outputs: [{ material_id: wip.id, qty: "90", unit_id: liter.id, output_type: "半成品" }] }).expect(200);
    let listed = (await agent.get("/api/production-batches").expect(200)).body.find((row: any) => row.id === batch.id);
    expect(listed.production_date).toBe("2026-08-17");
    expect(JSON.parse(listed.inputs_json)[0].qty).toBe("180");
    expect(JSON.parse(listed.outputs_json)[0].material_id).toBe(wip.id);
    expect((await agent.get("/api/inventory").expect(200)).body.find((row: any) => row.material_id === wip.id)?.base_qty).toBe(90);
    await agent.delete(`/api/production-batches/${batch.id}`).expect(200);
    expect((await agent.get("/api/production-batches").expect(200)).body.find((row: any) => row.id === batch.id)).toBeUndefined();
    expect((await agent.get("/api/inventory").expect(200)).body.find((row: any) => row.batch_no === "TEST-PB-OIL")).toBeUndefined();
    const updatedTask = (await agent.get("/api/production-tasks").expect(200)).body.find((row: any) => row.id === task.id);
    expect(updatedTask.status).toBe("进行中");
  });

  it("销售交付可编辑并删除，库存与销售交付状态同步重算", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const customer = boot.partners.find((p: any) => p.type === "customer");
    const product = boot.materials.find((m: any) => m.category_name === "成品");
    const liter = boot.units.find((u: any) => u.symbol === "L");
    await agent.post("/api/goods-receipts").send({ material_id: product.id, batch_no: "TEST-DO-OIL", qty: "100", unit_id: liter.id, receipt_date: "2026-08-16", source_type: "期初/补录" }).expect(201);
    await agent.post("/api/goods-receipts").send({ material_id: product.id, batch_no: "TEST-DO-OIL-B", qty: "80", unit_id: liter.id, receipt_date: "2026-08-16", source_type: "期初/补录" }).expect(201);
    const so = (await agent.post("/api/sales-orders").send({ customer_id: customer.id, order_date: "2026-08-16", items: [{ material_id: product.id, qty: "100", unit_id: liter.id, price: "16" }] }).expect(201)).body;
    const delivery = (await agent.post("/api/delivery-orders").send({ sales_order_id: so.id, material_id: product.id, batch_no: "TEST-DO-OIL", qty: "60", unit_id: liter.id, delivery_date: "2026-08-16" }).expect(201)).body;
    await agent.put(`/api/delivery-orders/${delivery.id}`).send({ material_id: product.id, batch_no: "TEST-DO-OIL-B", qty: "40", unit_id: liter.id, delivery_date: "2026-08-17" }).expect(200);
    let order = (await agent.get("/api/sales-orders").expect(200)).body.find((row: any) => row.id === so.id);
    expect(order.delivery_status).toBe("部分发货");
    let inventory = (await agent.get("/api/inventory").expect(200)).body.find((row: any) => row.batch_no === "TEST-DO-OIL");
    expect(inventory.base_qty).toBe(100);
    inventory = (await agent.get("/api/inventory").expect(200)).body.find((row: any) => row.batch_no === "TEST-DO-OIL-B");
    expect(inventory.base_qty).toBe(40);
    await agent.delete(`/api/delivery-orders/${delivery.id}`).expect(200);
    order = (await agent.get("/api/sales-orders").expect(200)).body.find((row: any) => row.id === so.id);
    expect(order.delivery_status).toBe("未发货");
    expect((await agent.get("/api/delivery-orders").expect(200)).body.find((row: any) => row.id === delivery.id)).toBeUndefined();
    inventory = (await agent.get("/api/inventory").expect(200)).body.find((row: any) => row.batch_no === "TEST-DO-OIL");
    expect(inventory.base_qty).toBe(100);
  });

  it("销售交付可不指定成品批次，按成品物料总量扣减库存", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const customer = boot.partners.find((p: any) => p.type === "customer");
    const product = boot.materials.find((m: any) => m.category_name === "成品");
    const liter = boot.units.find((u: any) => u.symbol === "L");
    await agent.post("/api/goods-receipts").send({ material_id: product.id, batch_no: "TEST-TOTAL-OIL-A", qty: "30", unit_id: liter.id, receipt_date: "2026-08-17", source_type: "期初/补录" }).expect(201);
    await agent.post("/api/goods-receipts").send({ material_id: product.id, batch_no: "TEST-TOTAL-OIL-B", qty: "30", unit_id: liter.id, receipt_date: "2026-08-17", source_type: "期初/补录" }).expect(201);
    const so = (await agent.post("/api/sales-orders").send({ customer_id: customer.id, order_date: "2026-08-17", items: [{ material_id: product.id, qty: "50", unit_id: liter.id, price: "16" }] }).expect(201)).body;
    await agent.post("/api/delivery-orders").send({ sales_order_id: so.id, material_id: product.id, qty: "50", unit_id: liter.id, delivery_date: "2026-08-17" }).expect(201);
    const inventoryTotal = (await agent.get("/api/inventory").expect(200)).body
      .filter((row: any) => row.material_id === product.id)
      .reduce((sum: number, row: any) => sum + Number(row.base_qty), 0);
    expect(inventoryTotal).toBe(10);
    const consistency = (await agent.get("/api/consistency").expect(200)).body;
    expect(consistency.errors).toEqual([]);
  });

  it("销售收款可编辑并删除，销售收款状态同步重算", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const customer = boot.partners.find((p: any) => p.type === "customer");
    const product = boot.materials.find((m: any) => m.category_name === "成品");
    const liter = boot.units.find((u: any) => u.symbol === "L");
    const so = (await agent.post("/api/sales-orders").send({ customer_id: customer.id, order_date: "2026-08-16", items: [{ material_id: product.id, qty: "100", unit_id: liter.id, price: "16" }] }).expect(201)).body;
    const receipt = (await agent.post("/api/sales-receipts").send({ sales_order_id: so.id, amount: "800", received_date: "2026-08-16", method: "转账" }).expect(201)).body;
    await agent.put(`/api/sales-receipts/${receipt.id}`).send({ amount: "1600", received_date: "2026-08-17", method: "转账", reference_no: "REC-EDIT" }).expect(200);
    let order = (await agent.get("/api/sales-orders").expect(200)).body.find((row: any) => row.id === so.id);
    expect(order.receipt_status).toBe("已收款");
    await agent.delete(`/api/sales-receipts/${receipt.id}`).expect(200);
    order = (await agent.get("/api/sales-orders").expect(200)).body.find((row: any) => row.id === so.id);
    expect(order.receipt_status).toBe("未收款");
    expect((await agent.get("/api/sales-receipts").expect(200)).body.find((row: any) => row.id === receipt.id)).toBeUndefined();
  });

  it("缺少单位换算时不阻断录入，按原数量进入基础账", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const supplier = boot.partners.find((p: any) => p.type === "supplier");
    const raw = boot.materials.find((m: any) => m.category_name === "原材料");
    const liter = boot.units.find((u: any) => u.symbol === "L");
    const purchase = (await agent.post("/api/purchase-orders").send({ supplier_id: supplier.id, source_type: "经营备货", order_date: "2026-08-17", items: [{ material_id: raw.id, qty: "12", unit_id: liter.id, price: "1" }] }).expect(201)).body;
    const order = (await agent.get("/api/purchase-orders").expect(200)).body.find((row: any) => row.id === purchase.id);
    expect(order.total_amount).toBe("12.00");
  });

  it("生产领料按物料总库存扣减，不要求选择具体原料批次", async () => {
    const { buildApp } = await import("../src/server.js");
    const app = buildApp();
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ username: "admin", password: "test-password" }).expect(200);
    const boot = (await agent.get("/api/bootstrap").expect(200)).body;
    const raw = boot.materials.find((m: any) => m.category_name === "原材料");
    const product = boot.materials.find((m: any) => m.category_name === "成品");
    const liter = boot.units.find((u: any) => u.symbol === "L");
    await agent.post("/api/goods-receipts").send({ material_id: raw.id, batch_no: "TEST-TOTAL-RAW-A", qty: "60", unit_id: raw.base_unit_id, receipt_date: "2026-08-17", source_type: "期初/补录" }).expect(201);
    await agent.post("/api/goods-receipts").send({ material_id: raw.id, batch_no: "TEST-TOTAL-RAW-B", qty: "60", unit_id: raw.base_unit_id, receipt_date: "2026-08-17", source_type: "期初/补录" }).expect(201);
    const task = (await agent.post("/api/production-tasks").send({ production_type: "库存备货", product_id: product.id, plan_qty: "40", unit_id: liter.id, plan_date: "2026-08-17" }).expect(201)).body;
    await agent.post("/api/production-batches").send({ task_id: task.id, production_date: "2026-08-17", inputs: [{ material_id: raw.id, qty: "100", unit_id: raw.base_unit_id }], outputs: [{ material_id: product.id, qty: "40", unit_id: liter.id, output_type: "成品" }] }).expect(201);
    const inventory = (await agent.get("/api/inventory").expect(200)).body.filter((row: any) => row.material_id === raw.id);
    const total = inventory.reduce((sum: number, row: any) => sum + Number(row.base_qty), 0);
    expect(total).toBe(20);
  });
});
