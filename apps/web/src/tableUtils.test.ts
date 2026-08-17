import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { sortRowsForTable, tableRowKey } from "./tableUtils";

describe("表格排序基础行为", () => {
  it("按名称排序时整行数据必须一起移动", () => {
    const rows = [
      { id: "raw", name: "原材料", description: "采购、生产投入和原料库存监管使用", enabled: 1 },
      { id: "wip", name: "半成品", description: "过程品或待进一步加工物料", enabled: 1 },
      { id: "fin", name: "成品", description: "销售交付和成品库存监管使用", enabled: 1 }
    ];

    const sorted = sortRowsForTable(rows, { key: "name", asc: true });

    expect(sorted.map((row) => row.name)).toEqual(["半成品", "成品", "原材料"]);
    expect(sorted.map((row) => row.description)).toEqual([
      "过程品或待进一步加工物料",
      "销售交付和成品库存监管使用",
      "采购、生产投入和原料库存监管使用"
    ]);
    expect(sorted.map((row) => tableRowKey(row, 0))).toEqual(["id:wip", "id:fin", "id:raw"]);
  });

  it("新增业务摘要字段必须配置中文表头", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "apps/web/src/App.tsx"), "utf8");
    for (const [field, label] of Object.entries({
      delivered_qty: "已交付数量",
      undelivered_qty: "未交付数量",
      planned_qty: "已安排数量",
      produced_qty: "已生产数量",
      remaining_plan_qty: "待安排数量"
    })) {
      expect(source).toContain(`${field}: "${label}"`);
    }
  });

  it("销售出库批次选择必须使用可追加查找行", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "apps/web/src/App.tsx"), "utf8");
    expect(source).toContain("function FinishedBatchPicker");
    expect(source).toContain("查找批次");
    expect(source).toContain("addDeliveryBatchRow");
    expect(source).not.toContain("按住 Command/Ctrl 可选择多个批次");
  });
});
