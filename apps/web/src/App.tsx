import React, { FormEvent, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArrowUpDown, Ban, BarChart3, Bot, ChartScatter, ChevronDown, CirclePlus, Database, FileDown, LayoutDashboard, LogOut, MessageCircle, Package, Pencil, Plus, RefreshCw, Search, Settings2, RotateCcw, Wifi } from "lucide-react";
import "./styles.css";
import { sortRowsForTable, tableRowKey } from "./tableUtils";

type Row = Record<string, any>;

const aiProviderDefaults: Record<string, { base_url: string; model: string }> = {
  "DeepSeek": { base_url: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  "通义千问": { base_url: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
  "智谱": { base_url: "https://open.bigmodel.cn/api/paas/v4", model: "glm-5.2" },
  "月之暗面": { base_url: "https://api.moonshot.ai/v1", model: "kimi-k2" },
  "火山引擎": { base_url: "https://ark.cn-beijing.volces.com/api/v3", model: "doubao-seed-1-6-250615" }
};

const modules = [
  { key: "dashboard", label: "经营看板", icon: LayoutDashboard },
  { key: "master", label: "基础资料", icon: Package },
  { key: "purchase", label: "采购入库", icon: Plus },
  { key: "production", label: "生产管理", icon: Database },
  { key: "sales", label: "销售交付", icon: FileDown },
  { key: "inventory", label: "库存台账", icon: Package },
  { key: "ai", label: "AI 助手", icon: Bot }
];

const labels: Record<string, string> = { order_no: "订单编号", payment_no: "付款编号", receipt_no: "收款/入库编号", task_no: "生产计划编号", batch_no: "批次号", delivery_no: "交付编号", code: "系统编码", name: "名称", symbol: "单位符号", description: "说明", enabled: "状态", sort_order: "排序", created_at: "创建时间", updated_at: "更新时间", category_name: "物料类型", material_name: "物料名称", product_name: "产品", supplier_name: "供应商", customer_name: "客户", order_date: "下单日期", expected_date: "预计日期", receipt_date: "入库日期", paid_date: "付款日期", received_date: "收款日期", production_date: "生产日期", delivery_date: "交付日期", source_type: "来源", status: "业务状态", arrival_status: "到货状态", payment_status: "付款状态", delivery_status: "交付状态", receipt_status: "收款状态", production_status: "生产状态", total_amount: "订单金额", paid_amount: "累计付款", unpaid_amount: "未付款", received_amount: "累计收款", unreceived_amount: "未收款", amount: "金额", price: "单价", qty: "数量", base_qty: "库存数量", base_unit: "库存单位", unit: "单位", unit_group: "单位分类", from_unit_name: "换出单位", to_unit_name: "换入单位", factor: "换算比例", precision: "保留位数", spec: "规格", warning_qty: "预警数量", remark: "备注", contact: "联系人", phone: "联系电话", address: "地址", category_note: "主营类型", type: "档案类型", method: "方式", reference_no: "参考号", production_type: "生产类型", plan_qty: "计划数量", planned_qty: "已安排数量", produced_qty: "已生产数量", remaining_plan_qty: "待安排数量", remaining_production_qty: "待生产数量", planned_input_summary: "计划原材料", input_summary: "投入明细", output_summary: "产出明细", delivered_qty: "已交付数量", undelivered_qty: "未交付数量", plan_date: "计划日期", loss_note: "备注", flow_no: "流水编号", flow_type: "流水类型", flow_date: "日期", direction_name: "出入方向", order_qty: "订单数量", arrived_qty: "已入库数量", remaining_qty: "待入库数量" };
const hiddenFields = new Set(["id", "code", "sort_order", "category_id", "base_unit_id", "unit_id", "supplier_id", "customer_id", "sales_order_id", "purchase_order_id", "product_id", "material_id", "base_plan_qty", "planned_inputs_json", "inputs_json", "outputs_json", "voided", "source_id", "source_type", "from_unit_id", "to_unit_id", "task_id", "direction"]);
const recordDateFields = ["flow_date", "order_date", "receipt_date", "paid_date", "received_date", "production_date", "delivery_date", "plan_date", "created_at"];

function businessToday() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function formatCell(key: string, value: unknown) {
  if (key === "enabled") return Number(value) ? "启用" : "已停用";
  if (key === "type") return value === "supplier" ? "供应商" : value === "customer" ? "客户" : String(value ?? "");
  if (key.endsWith("_at") && value) return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date(String(value))).replaceAll("/", "-");
  if (typeof value === "string" && value.trim().startsWith("[{")) return "";
  return String(value ?? "");
}

function isStatusField(key: string) { return key === "status" || key.endsWith("_status"); }
function statusTone(value: unknown) {
  const text = String(value ?? "");
  if (text.includes("完成") || text.includes("全部") || text.includes("已付款") || text.includes("已收款")) return "done";
  if (text.includes("部分") || text.includes("已确认") || text.includes("已安排")) return "partial";
  return "pending";
}

function isCategoricalColumn(key: string) {
  return ["category_name", "material_name", "product_name", "supplier_name", "customer_name", "unit", "base_unit", "type", "source_type", "status", "arrival_status", "payment_status", "delivery_status", "receipt_status", "production_status", "production_type", "method", "direction_name", "flow_type"].includes(key);
}

function unitLabelFor(key: string, row?: Row) {
  if (key.includes("amount") || key === "price") return "元";
  if (key === "qty" || key.endsWith("_qty")) return String(row?.unit ?? row?.base_unit ?? "");
  if (key === "base_qty" || key === "base_plan_qty") return String(row?.base_unit ?? row?.unit ?? "");
  return "";
}

async function api(path: string, options: RequestInit = {}) {
  const res = await fetch(`/api${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(options.headers ?? {}) },
    ...options
  });
  if (!res.ok) throw new Error((await res.json()).error ?? "请求失败");
  return res.headers.get("content-type")?.includes("application/json") ? res.json() : res.text();
}

function DataTable({ rows, title, exportName, actions }: { rows: Row[]; title: string; exportName?: string; actions?: (row: Row) => React.ReactNode }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const preferenceKey = `fuyuda:table:${title}:hidden`;
  const [hidden, setHidden] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(preferenceKey) ?? "[]"); } catch { return []; } });
  const [sort, setSort] = useState<{ key: string; asc: boolean } | null>(null);
  const [columnFilters, setColumnFilters] = useState<Record<string, string>>({});
  useEffect(() => setPage(1), [title]);
  useEffect(() => setPage(1), [q, columnFilters, sort?.key, sort?.asc]);
  useEffect(() => { localStorage.setItem(preferenceKey, JSON.stringify(hidden)); }, [hidden, preferenceKey]);
  // API failures and future list endpoints must not take down the whole workspace.
  const safeRows = Array.isArray(rows) ? rows : [];
  const columns = useMemo(() => Object.keys(safeRows[0] ?? {}).filter((key) => !hiddenFields.has(key)), [safeRows]);
  const visibleColumns = columns.filter((column) => !hidden.includes(column));
  const categoricalColumns = visibleColumns.filter((column) => isCategoricalColumn(column) && new Set(safeRows.map((row) => formatCell(column, row[column])).filter(Boolean)).size > 1);
  const filtered = safeRows.filter((row) => JSON.stringify(row).toLowerCase().includes(q.toLowerCase()) && Object.entries(columnFilters).every(([key, value]) => !value || formatCell(key, row[key]) === value));
  const sorted = sortRowsForTable(filtered, sort);
  const pageRows = sorted.slice((page - 1) * 10, page * 10);
  return (
    <section className="panel">
      <div className="toolbar">
        <h2>{title}</h2>
        <label className="search"><Search size={16} /><input value={q} onChange={(event) => setQ(event.target.value)} placeholder="搜索" /></label>
        {exportName && <a className="iconBtn" href={`/api/export/${exportName}.csv`} title="导出当前模块"><FileDown size={17} /></a>}
      </div>
      <details className="columns">
        <summary>列选择</summary>
        {columns.map((column) => (
          <label key={column}><input type="checkbox" checked={!hidden.includes(column)} onChange={() => setHidden(hidden.includes(column) ? hidden.filter((x) => x !== column) : [...hidden, column])} />{labels[column] ?? column}</label>
        ))}
      </details>
      {categoricalColumns.length > 0 && <div className="tableFilters">{categoricalColumns.map((column) => {
        const values = Array.from(new Set(safeRows.map((row) => formatCell(column, row[column])).filter(Boolean))).sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true }));
        return <label key={column}>{labels[column] ?? column}<select value={columnFilters[column] ?? ""} onChange={(event) => setColumnFilters((items) => ({ ...items, [column]: event.target.value }))}><option value="">全部</option>{values.map((value) => <option key={value}>{value}</option>)}</select></label>;
      })}</div>}
      <div className="tableWrap">
        <table>
          <thead><tr>{visibleColumns.map((column) => <th key={column}><button className="sortHeader" onClick={() => setSort(sort?.key === column ? { key: column, asc: !sort.asc } : { key: column, asc: true })}>{labels[column] ?? column}<ArrowUpDown size={13} /></button></th>)}{actions && <th className="actionHeader">操作</th>}</tr></thead>
          <tbody>
            {pageRows.map((row, index) => {
              const rowKey = tableRowKey(row, (page - 1) * 10 + index);
              return <tr key={rowKey}>{visibleColumns.map((column) => <td key={`${rowKey}:${column}`}>{isStatusField(column) ? <span className={`status ${statusTone(row[column])}`}>{formatCell(column, row[column])}</span> : formatCell(column, row[column])}</td>)}{actions && <td className="rowActions">{actions(row)}</td>}</tr>;
            })}
            {!pageRows.length && <tr><td colSpan={Math.max(visibleColumns.length, 1)} className="empty">暂无数据</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <button disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
        <span>第 {page} 页 / 共 {Math.max(1, Math.ceil(filtered.length / 10))} 页</span>
        <button disabled={page >= Math.ceil(filtered.length / 10)} onClick={() => setPage(page + 1)}>下一页</button>
      </div>
    </section>
  );
}

function previewDate(row: Row) {
  const value = recordDateFields.map((field) => row[field]).find(Boolean);
  return value ? new Date(String(value)) : null;
}

function DataPreview({ title, rows, amountKey = "total_amount" }: { title: string; rows: Row[]; amountKey?: string }) {
  const now = new Date();
  const [periodType, setPeriodType] = useState<"日" | "周" | "月" | "季" | "年">("月");
  const [year, setYear] = useState(now.getFullYear());
  const [slot, setSlot] = useState(now.getMonth() + 1);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [materialFilter, setMaterialFilter] = useState("");
  const categoryOptions = Array.from(new Set(rows.map((row) => String(row.category_name ?? "")).filter(Boolean))).sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true }));
  const categoryRows = categoryFilter ? rows.filter((row) => row.category_name === categoryFilter) : rows;
  const materialOptions = Array.from(new Set(categoryRows.map((row) => String(row.material_name ?? row.product_name ?? "")).filter(Boolean))).sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true }));
  useEffect(() => { if (materialFilter && !materialOptions.includes(materialFilter)) setMaterialFilter(""); }, [materialFilter, materialOptions]);
  const previewRows = materialFilter ? categoryRows.filter((row) => (row.material_name ?? row.product_name) === materialFilter) : categoryRows;
  const columns = useMemo(() => Array.from(new Set(rows.flatMap((row) => Object.keys(row)))).filter((key) => !hiddenFields.has(key)), [rows]);
  const numericColumns = columns.filter((key) => previewRows.some((row) => row[key] !== "" && row[key] !== null && Number.isFinite(Number(row[key]))));
  const defaultX = numericColumns.includes(amountKey) ? amountKey : numericColumns[0] ?? "";
  const [xField, setXField] = useState(defaultX);
  const [yField, setYField] = useState("");
  const datedRows = previewRows.map(previewDate).filter((date): date is Date => date instanceof Date && !Number.isNaN(date.getTime()));
  const years = Array.from(new Set([now.getFullYear(), ...datedRows.map((date) => date.getFullYear())])).sort((a, b) => b - a);
  const filtered = previewRows.filter((row) => {
    const date = previewDate(row);
    if (!date) return false;
    if (date.getFullYear() !== year) return false;
    if (periodType === "月") return date.getMonth() + 1 === slot;
    if (periodType === "季") return Math.floor(date.getMonth() / 3) + 1 === slot;
    if (periodType === "日") return date.getMonth() + 1 === now.getMonth() + 1 && date.getDate() === slot;
    if (periodType === "周") { const start = new Date(year, 0, 1); const week = Math.ceil(((date.getTime() - start.getTime()) / 86400000 + start.getDay() + 1) / 7); return week === slot; }
    return true;
  });
  const labelForRow = (row: Row, index: number) => {
    const date = previewDate(row);
    if (!date) return `记录${index + 1}`;
    if (periodType === "年") return `${date.getMonth() + 1}月`;
    if (periodType === "季") return `${date.getMonth() + 1}月`;
    if (periodType === "月" || periodType === "周") return `${date.getMonth() + 1}-${date.getDate()}`;
    return `${date.getDate()}日`;
  };
  const canCompare = numericColumns.filter((column) => column !== xField).length > 0;
  const barPoints: { label: string; value: number; row: Row }[] = Array.from(filtered.reduce((map, row, index) => {
    const label = labelForRow(row, index);
    const current = map.get(label) ?? { label, value: 0, row };
    current.value += xField ? Number(row[xField] ?? 0) || 0 : 1;
    map.set(label, current);
    return map;
  }, new Map<string, { label: string; value: number; row: Row }>()).values());
  const scatterRows = filtered.slice(0, 12);
  const xValues = yField && canCompare ? scatterRows.map((row, index) => Number(row[xField]) || index + 1) : barPoints.map((point) => point.value);
  const yValues = yField && canCompare ? scatterRows.map((row, index) => Number(row[yField]) || index + 1) : [];
  const pointLabels = yField && canCompare ? scatterRows.map(labelForRow) : barPoints.map((point) => point.label);
  const maxX = Math.max(...xValues, 1); const maxY = Math.max(...yValues, 1);
  const slotOptions = periodType === "月" ? Array.from({ length: 12 }, (_, index) => index + 1) : periodType === "季" ? [1, 2, 3, 4] : periodType === "周" ? Array.from({ length: 53 }, (_, index) => index + 1) : [now.getDate()];
  const chartTitle = yField ? `${labels[xField] ?? xField} 与 ${labels[yField] ?? yField} 散点关系` : xField ? `${labels[xField] ?? xField}分布` : "记录数量按时间分布";
  const sample = yField && canCompare ? scatterRows[0] : barPoints[0]?.row;
  const xAxisLabel = yField && canCompare ? `${labels[xField] ?? xField}${unitLabelFor(xField, sample) ? `（${unitLabelFor(xField, sample)}）` : ""}` : "业务日期";
  const yAxisLabel = yField && canCompare ? `${labels[yField] ?? yField}${unitLabelFor(yField, sample) ? `（${unitLabelFor(yField, sample)}）` : ""}` : `${labels[xField] ?? "记录数量"}${unitLabelFor(xField, sample) ? `（${unitLabelFor(xField, sample)}）` : ""}`;
  return <section className="preview"><div className="previewHead"><div><h2>{title}数据预览</h2><span>{chartTitle}</span></div><div className="previewControls"><div className="segment">{(["日", "周", "月", "季", "年"] as const).map((item) => <button key={item} className={periodType === item ? "selected" : ""} onClick={() => { setPeriodType(item); setSlot(item === "月" ? now.getMonth() + 1 : item === "季" ? Math.floor(now.getMonth() / 3) + 1 : item === "日" ? now.getDate() : 1); }}>{item}</button>)}</div><select aria-label="年份" value={year} onChange={(event) => setYear(Number(event.target.value))}>{years.map((item) => <option key={item}>{item}</option>)}</select>{periodType !== "年" && <select aria-label="时间段" value={slot} onChange={(event) => setSlot(Number(event.target.value))}>{slotOptions.map((item) => <option key={item} value={item}>{periodType === "月" ? `${item}月` : periodType === "季" ? `第${item}季` : periodType === "周" ? `第${item}周` : `${item}日`}</option>)}</select>}</div></div><div className="variablePick">{categoryOptions.length > 0 && <label>物料类型<select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setMaterialFilter(""); }}><option value="">全部</option>{categoryOptions.map((item) => <option key={item}>{item}</option>)}</select></label>}{materialOptions.length > 0 && <label>具体物料<select value={materialFilter} onChange={(event) => setMaterialFilter(event.target.value)}><option value="">全部物料</option>{materialOptions.map((item) => <option key={item}>{item}</option>)}</select></label>}<label>变量一<select value={xField} onChange={(event) => { setXField(event.target.value); if (event.target.value === yField) setYField(""); }}><option value="">记录数量</option>{numericColumns.map((column) => <option key={column} value={column}>{labels[column] ?? column}</option>)}</select></label>{canCompare && <label>变量二（可选）<select value={yField} onChange={(event) => setYField(event.target.value)}><option value="">不选择：柱状图</option>{numericColumns.filter((column) => column !== xField).map((column) => <option key={column} value={column}>{labels[column] ?? column}</option>)}</select></label>}<span className="chartMode">{yField && canCompare ? <><ChartScatter size={16} />散点图</> : <><BarChart3 size={16} />柱状图</>}</span></div><div className="chartFrame"><span className="axisLabel yAxis">{yAxisLabel}</span><div className={yField && canCompare ? "scatterChart" : "barChart"}>{!filtered.length && <div className="empty">所选时间没有可展示的数据</div>}{(yField && canCompare ? scatterRows : barPoints.slice(0, 12)).map((_row, index) => yField && canCompare ? <div className="scatterPoint" key={index} style={{ left: `${8 + (xValues[index] / maxX) * 78}%`, bottom: `${10 + (yValues[index] / maxY) * 76}%` }}><i /><span>{pointLabels[index]}</span></div> : <div className="barItem" key={pointLabels[index]}><i style={{ height: `${Math.max(8, xValues[index] / maxX * 100)}%` }} /><span>{pointLabels[index]}</span></div>)}</div><span className="axisLabel xAxis">{xAxisLabel}</span></div></section>;
}

function DashboardScreen({ cards, onGo }: { cards: Row; onGo: (module: string, view: string) => void }) {
  const alerts = [
    { count: Number(cards.pendingPurchases ?? 0), text: "笔采购订单待到货", module: "purchase", view: "采购订单" },
    { count: Number(cards.unpaidPurchases ?? 0), text: `笔采购款待支付，合计 ${Number(cards.unpaidAmount ?? 0).toFixed(2)}`, module: "purchase", view: "采购付款" },
    { count: Number(cards.pendingSales ?? 0), text: "笔销售订单待交付", module: "sales", view: "销售订单" },
    { count: Number(cards.unreceivedSales ?? 0), text: `笔销售款待收，合计 ${Number(cards.unreceivedAmount ?? 0).toFixed(2)}`, module: "sales", view: "销售收款" }
  ].filter((item) => item.count > 0);
  const flow = [{ label: "采购订单", module: "purchase", view: "采购订单" }, { label: "到货入库", module: "purchase", view: "到货入库" }, { label: "原材料库存", module: "inventory", view: "原材料库存" }, { label: "生产计划", module: "production", view: "生产计划" }, { label: "成品库存", module: "inventory", view: "成品库存" }, { label: "销售交付", module: "sales", view: "销售交付" }, { label: "销售收款", module: "sales", view: "销售收款" }];
  return <div className="dashboard"><section className="screenTop"><div><h2>经营总览</h2><span>采购、生产、库存与交付的实时业务视图</span></div><div className="screenTime">当前待办 {alerts.length} 项</div></section><div className="screenMetrics"><button onClick={() => onGo("inventory", "原材料库存")}><b>{cards.rawStockBatches ?? 0}</b><span>原材料库存批次</span></button><button onClick={() => onGo("inventory", "成品库存")}><b>{cards.productStockBatches ?? 0}</b><span>成品库存批次</span></button><button onClick={() => onGo("purchase", "采购订单")}><b>{cards.pendingPurchases ?? 0}</b><span>待到货采购</span></button><button onClick={() => onGo("sales", "销售订单")}><b>{cards.pendingSales ?? 0}</b><span>待交付销售</span></button></div><section className="flowBoard"><div className="sectionHeading"><h2>业务流程</h2><span>点击节点进入对应工作区</span></div><div className="flowchart">{flow.map((item, index) => <React.Fragment key={item.label}><button className={`flowNode step${index + 1}`} onClick={() => onGo(item.module, item.view)}><small>第 {index + 1} 步</small><b>{item.label}</b></button>{index < flow.length - 1 && <div className="flowConnector" aria-hidden="true"><i /></div>}</React.Fragment>)}</div></section><section className="noticeBoard"><div className="sectionHeading"><h2>关键提醒</h2><span>需处理的订单与资金事项</span></div>{alerts.length ? <div className="notices">{alerts.map((item) => <button key={item.text} onClick={() => onGo(item.module, item.view)}><b>{item.count}</b><span>{item.text}</span><i>查看</i></button>)}</div> : <div className="empty">当前没有待处理的订单或款项</div>}</section></div>;
}

function Login({ onDone }: { onDone: () => void }) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await api("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <main className="login">
      <form onSubmit={submit} className="loginBox">
        <h1>富渔达数字化管理系统</h1>
        <p>单一厂家账号登录，操作将写入审计日志。</p>
        <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="账号" />
        <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="密码" type="password" />
        {error && <div className="error">{error}</div>}
        <button>登录</button>
      </form>
    </main>
  );
}

function QuickForm({ boot, refresh }: { boot: Row; refresh: () => void }) {
  const [message, setMessage] = useState("");
  const supplier = boot.partners?.find((p: Row) => p.type === "supplier");
  const customer = boot.partners?.find((p: Row) => p.type === "customer");
  const raw = boot.materials?.find((m: Row) => m.category_name === "原材料");
  const product = boot.materials?.find((m: Row) => m.category_name === "成品");
  const unit = boot.units?.[0];
  const liter = boot.units?.find((u: Row) => u.symbol === "L") ?? unit;
  async function runDemo() {
    setMessage("正在写入业务闭环...");
    try {
      const po = await api("/purchase-orders", { method: "POST", body: JSON.stringify({ supplier_id: supplier.id, source_type: "经营备货", order_date: new Date().toISOString().slice(0, 10), items: [{ material_id: raw.id, qty: 1, unit_id: boot.units.find((u: Row) => u.symbol === "t")?.id, price: 4800 }] }) });
      const rawBatch = `RAW-${Date.now()}`;
      await api("/goods-receipts", { method: "POST", body: JSON.stringify({ purchase_order_id: po.id, supplier_id: supplier.id, material_id: raw.id, batch_no: rawBatch, qty: 1000, unit_id: raw.base_unit_id, receipt_date: new Date().toISOString().slice(0, 10) }) });
      await api("/purchase-payments", { method: "POST", body: JSON.stringify({ purchase_order_id: po.id, amount: 4800, paid_date: new Date().toISOString().slice(0, 10), method: "转账" }) });
      const so = await api("/sales-orders", { method: "POST", body: JSON.stringify({ customer_id: customer.id, order_date: new Date().toISOString().slice(0, 10), items: [{ material_id: product.id, qty: 200, unit_id: liter.id, price: 16 }] }) });
      const task = await api("/production-tasks", { method: "POST", body: JSON.stringify({ sales_order_id: so.id, production_type: "销售驱动", product_id: product.id, plan_qty: 200, unit_id: liter.id, plan_date: new Date().toISOString().slice(0, 10) }) });
      const outBatch = `OIL-${Date.now()}`;
      await api("/production-batches", { method: "POST", body: JSON.stringify({ task_id: task.id, production_date: new Date().toISOString().slice(0, 10), inputs: [{ material_id: raw.id, batch_no: rawBatch, qty: 300, unit_id: raw.base_unit_id }], outputs: [{ material_id: product.id, batch_no: outBatch, qty: 200, unit_id: liter.id, output_type: "成品" }] }) });
      setMessage("采购、入库、付款、销售、生产已提交。请在库存台账查看流水。");
      refresh();
    } catch (err) {
      setMessage((err as Error).message);
    }
  }
  return <div className="quick"><button onClick={runDemo}><Plus size={17} />写入一组演示业务闭环</button>{message && <span>{message}</span>}</div>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

function Pick({ name, items, valueKey = "id", labelKey = "name", defaultValue, required = true }: { name: string; items: Row[]; valueKey?: string; labelKey?: string; defaultValue?: string; required?: boolean }) {
  return <select name={name} defaultValue={defaultValue} required={required}>{!required && <option value="">不关联</option>}{items.map((item) => <option key={String(item[valueKey])} value={String(item[valueKey])}>{String(item[labelKey] ?? item[valueKey])}</option>)}</select>;
}

function OrderPicker({ name, orders, label, defaultValue = "", required = true, onChange }: { name: string; orders: Row[]; label: string; defaultValue?: string; required?: boolean; onChange?: (value: string) => void }) {
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupText, setLookupText] = useState("");
  const [lookupDate, setLookupDate] = useState("");
  const sortedOrders = useMemo(() => [...orders].sort((a, b) => {
    const left = String(a.order_date ?? a.created_at ?? "");
    const right = String(b.order_date ?? b.created_at ?? "");
    return right.localeCompare(left) || String(b.order_no ?? "").localeCompare(String(a.order_no ?? ""));
  }), [orders]);
  const [selected, setSelected] = useState(defaultValue || (required ? String(sortedOrders[0]?.id ?? "") : ""));
  const [candidateId, setCandidateId] = useState("");
  const lookupResults = sortedOrders.filter((order) => {
    const text = `${order.order_no ?? ""} ${order.customer_name ?? ""} ${order.supplier_name ?? ""} ${order.material_name ?? ""}`.toLowerCase();
    return (!lookupText || text.includes(lookupText.toLowerCase())) && (!lookupDate || String(order.order_date ?? "").startsWith(lookupDate));
  }).slice(0, 12);
  const candidate = sortedOrders.find((order) => String(order.id) === candidateId);
  useEffect(() => {
    if (!required && selected === "") return;
    if (!sortedOrders.some((order) => String(order.id) === selected)) {
      const next = String(sortedOrders[0]?.id ?? "");
      setSelected(next);
      onChange?.(next);
    }
  }, [sortedOrders, selected, required, onChange]);
  const choose = (value: string) => {
    setSelected(value);
    setLookupOpen(false);
    onChange?.(value);
  };
  return <div className="orderPicker">
    <input type="hidden" name={name} value={selected} />
    <Field label={label}><select value={lookupOpen ? "__lookup__" : selected} onChange={(event) => {
      if (event.target.value === "__lookup__") {
        setLookupOpen(true);
        return;
      }
      choose(event.target.value);
    }} required={required}>
      <option value="__lookup__">查找订单</option>
      {!required && <option value="">不关联</option>}
      {sortedOrders.map((order) => <option key={String(order.id)} value={String(order.id)}>{String(order.order_no)} {order.customer_name || order.supplier_name ? `｜${order.customer_name ?? order.supplier_name}` : ""}{order.material_name ? `｜${order.material_name}` : ""}</option>)}
    </select></Field>
    {lookupOpen && <div className="orderLookup">
      <div className="lookupHead"><b>查找{label}</b><button type="button" className="plain" onClick={() => { setLookupOpen(false); setCandidateId(""); }}>关闭</button></div>
      <div className="lookupFilters">
        <Field label="号码 / 往来方 / 物料"><input value={lookupText} onChange={(event) => setLookupText(event.target.value)} placeholder="输入订单号、客户、供应商或物料" /></Field>
        <Field label="下单日期"><input type="date" value={lookupDate} onChange={(event) => setLookupDate(event.target.value)} /></Field>
      </div>
      <div className="lookupResults">
        {lookupResults.map((order) => <button type="button" key={String(order.id)} className={candidateId === String(order.id) ? "selected" : ""} onClick={() => setCandidateId(String(order.id))}>
          <b>{String(order.order_no)}</b>
          <span>{String(order.order_date ?? "未填日期")}</span>
          <span>{String(order.customer_name ?? order.supplier_name ?? "未填往来方")}</span>
          <span>{String(order.material_name ?? order.product_name ?? "未填物料")}</span>
        </button>)}
        {!lookupResults.length && <span className="empty">没有找到符合条件的订单</span>}
      </div>
      {candidate && <div className="lookupCandidate">
        <span>已暂存：<b>{String(candidate.order_no)}</b>{candidate.customer_name || candidate.supplier_name ? ` ｜ ${String(candidate.customer_name ?? candidate.supplier_name)}` : ""}{candidate.material_name ? ` ｜ ${String(candidate.material_name)}` : ""}</span>
        <button type="button" onClick={() => choose(String(candidate.id))}><Plus size={16} />确认使用</button>
      </div>}
    </div>}
  </div>;
}

function FinishedBatchPicker({ name, batches, label, required = false, onRemove, canRemove }: { name: string; batches: Row[]; label: string; required?: boolean; onRemove?: () => void; canRemove?: boolean }) {
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupText, setLookupText] = useState("");
  const [lookupDate, setLookupDate] = useState("");
  const [selected, setSelected] = useState(required ? String(batches[0]?.batch_no ?? "") : "");
  const [candidateNo, setCandidateNo] = useState("");
  const sortedBatches = useMemo(() => [...batches].sort((a, b) => {
    const left = String(a.flow_date ?? a.date ?? a.created_at ?? "");
    const right = String(b.flow_date ?? b.date ?? b.created_at ?? "");
    return right.localeCompare(left) || String(b.batch_no ?? "").localeCompare(String(a.batch_no ?? ""));
  }), [batches]);
  useEffect(() => {
    if (!selected) return;
    if (!sortedBatches.some((batch) => String(batch.batch_no) === selected)) setSelected("");
  }, [sortedBatches, selected]);
  const lookupResults = sortedBatches.filter((batch) => {
    const text = `${batch.batch_no ?? ""} ${batch.material_name ?? ""} ${batch.category_name ?? ""}`.toLowerCase();
    const date = String(batch.flow_date ?? batch.date ?? "");
    return (!lookupText || text.includes(lookupText.toLowerCase())) && (!lookupDate || date.startsWith(lookupDate));
  }).slice(0, 12);
  const candidate = sortedBatches.find((batch) => String(batch.batch_no) === candidateNo);
  const choose = (value: string) => {
    setSelected(value);
    setLookupOpen(false);
  };
  return <div className="batchPicker">
    <input type="hidden" name={name} value={selected} />
    <div className="batchPickerLine">
      <Field label={label}><select value={lookupOpen ? "__lookup__" : selected} onChange={(event) => {
        if (event.target.value === "__lookup__") {
          setLookupOpen(true);
          return;
        }
        choose(event.target.value);
      }} required={required}>
        <option value="__lookup__">查找批次</option>
        {!required && <option value="">不指定批次</option>}
        {sortedBatches.map((batch) => <option key={String(batch.batch_no)} value={String(batch.batch_no)}>{String(batch.batch_no)}{batch.material_name ? ` ｜ ${String(batch.material_name)}` : ""}{batch.base_qty ? ` ｜ ${Number(batch.base_qty).toFixed(3)} ${batch.base_unit ?? ""}` : ""}</option>)}
      </select></Field>
      {canRemove && <button type="button" className="tableIcon danger batchRemove" title="移除批次" onClick={onRemove}><Ban size={16} /></button>}
    </div>
    {lookupOpen && <div className="orderLookup">
      <div className="lookupHead"><b>查找{label}</b><button type="button" className="plain" onClick={() => { setLookupOpen(false); setCandidateNo(""); }}>关闭</button></div>
      <div className="lookupFilters">
        <Field label="批次号 / 物料"><input value={lookupText} onChange={(event) => setLookupText(event.target.value)} placeholder="输入批次号或物料名称" /></Field>
        <Field label="入库日期"><input type="date" value={lookupDate} onChange={(event) => setLookupDate(event.target.value)} /></Field>
      </div>
      <div className="lookupResults">
        {lookupResults.map((batch) => <button type="button" key={String(batch.batch_no)} className={candidateNo === String(batch.batch_no) ? "selected" : ""} onClick={() => setCandidateNo(String(batch.batch_no))}>
          <b>{String(batch.batch_no)}</b>
          <span>{String(batch.flow_date ?? batch.date ?? "未填日期")}</span>
          <span>{String(batch.material_name ?? "未填物料")}</span>
          <span>{Number(batch.base_qty ?? 0).toFixed(3)} {String(batch.base_unit ?? "")}</span>
        </button>)}
        {!lookupResults.length && <span className="empty">没有找到符合条件的批次</span>}
      </div>
      {candidate && <div className="lookupCandidate">
        <span>已暂存：<b>{String(candidate.batch_no)}</b>{candidate.material_name ? ` ｜ ${String(candidate.material_name)}` : ""} ｜ {Number(candidate.base_qty ?? 0).toFixed(3)} {String(candidate.base_unit ?? "")}</span>
        <button type="button" onClick={() => choose(String(candidate.batch_no))}><Plus size={16} />确认使用</button>
      </div>}
    </div>}
  </div>;
}

function materialKind(categoryName: string) {
  if (categoryName === "原材料") return "原材料";
  if (categoryName === "半成品") return "半成品";
  return "成品";
}

function CategoryManager({ rows, refresh }: { rows: Row[]; refresh: () => void }) {
  const [editing, setEditing] = useState<Row | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Row | null>(null);
  const [message, setMessage] = useState("");
  const coreOrder: Record<string, number> = { RAW: 1, WIP: 2, FIN: 3 };
  const displayRows = rows
    .map(({ sort_order: _sortOrder, ...row }) => row)
    .sort((a, b) => (coreOrder[String(a.code)] ?? 99) - (coreOrder[String(b.code)] ?? 99) || String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const form = new FormData(event.currentTarget);
    try {
      await api(`/categories/${editing.id}`, { method: "PUT", body: JSON.stringify({ name: form.get("name"), description: form.get("description"), enabled: form.get("enabled") === "1" ? 1 : 0 }) });
      setEditing(null); setMessage("物料类型已更新并写入审计记录。"); refresh();
    } catch (error) { setMessage((error as Error).message); }
  }
  async function deleteCategory() {
    if (!pendingDelete) return;
    try {
      await api(`/categories/${pendingDelete.id}`, { method: "DELETE" });
      setMessage(`物料类型“${pendingDelete.name}”已删除。`); setPendingDelete(null); refresh();
    } catch (error) { setMessage((error as Error).message); }
  }
  async function normalize() {
    try {
      const result = await api("/categories/normalize", { method: "POST" });
      const blocked = Array.isArray(result.blocked) && result.blocked.length ? `；${result.blocked.map((row: Row) => `“${row.name}”已关联 ${row.material_count} 个物料，需先调整物料档案`).join("，")}` : "";
      setMessage(`已整理物料类型，删除 ${result.deleted?.length ?? 0} 条无关联杂项${blocked}。`);
      refresh();
    } catch (error) { setMessage((error as Error).message); }
  }
  async function restore(row: Row) {
    try {
      await api(`/categories/${row.id}`, { method: "PUT", body: JSON.stringify({ enabled: 1 }) });
      setMessage(`物料类型“${row.name}”已恢复启用。`); refresh();
    } catch (error) { setMessage((error as Error).message); }
  }
  return <>
    {message && <div className="formMessage">{message}</div>}
    {editing && <form className="entryForm" onSubmit={save}><div className="formHeader"><h2>编辑物料类型</h2><button type="button" className="plain" onClick={() => setEditing(null)}>关闭</button></div><div className="formGrid"><Field label="物料类型名称"><input name="name" defaultValue={String(editing.name ?? "")} required /></Field><Field label="说明"><input name="description" defaultValue={String(editing.description ?? "")} /></Field><Field label="状态"><select name="enabled" defaultValue={String(editing.enabled ?? 1)}><option value="1">启用</option><option value="0">停用</option></select></Field></div><div className="formFooter"><button type="submit"><Pencil size={17} />保存修改</button></div></form>}
    {pendingDelete && <div className="confirmBar"><span>确认删除“{String(pendingDelete.name)}”？若它已被物料档案引用，系统会阻止删除并提示关联数量。</span><button onClick={deleteCategory}><Ban size={17} />确认删除</button><button className="plain" onClick={() => setPendingDelete(null)}>取消</button></div>}
    <DataTable title="物料类型" rows={displayRows} actions={(row) => Number(row.enabled) ? <><button className="tableIcon" title="编辑物料类型" onClick={() => { setEditing(rows.find((item) => item.id === row.id) ?? row); setMessage(""); }}><Pencil size={16} /></button><button className="tableIcon danger" title="删除物料类型" onClick={() => { setPendingDelete(row); setMessage(""); }}><Ban size={16} /></button></> : <button className="tableIcon" title="恢复物料类型" onClick={() => restore(row)}><RotateCcw size={16} /></button>} />
  </>;
}

function StatusManagedTable({ title, entity, rows, refresh, fields = ["name"] }: { title: string; entity: string; rows: Row[]; refresh: () => void; fields?: string[] }) {
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState<Row | null>(null);
  const displayRows = title.includes("物料档案") ? rows.map(({ created_at: _created, updated_at: _updated, ...row }) => row) : rows;
  async function change(row: Row, enabled: number) {
    try {
      if (enabled) await api(`/${entity}/${row.id}`, { method: "PUT", body: JSON.stringify({ enabled: 1 }) });
      else await api(`/${entity}/${row.id}`, { method: "DELETE" });
      setMessage(enabled ? `“${row.name}”已恢复启用。` : `“${row.name}”已删除。`);
      refresh();
    } catch (error) { setMessage((error as Error).message); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!editing) return;
    const form = new FormData(event.currentTarget); const body = Object.fromEntries(fields.map((field) => [field, form.get(field)]));
    try { await api(`/${entity}/${editing.id}`, { method: "PUT", body: JSON.stringify(body) }); setEditing(null); setMessage("已保存修改。"); refresh(); } catch (error) { setMessage((error as Error).message); }
  }
  return <>{message && <div className="formMessage">{message}</div>}{editing && <form className="entryForm" onSubmit={save}><div className="formHeader"><h2>编辑{title}</h2><button className="plain" type="button" onClick={() => setEditing(null)}>关闭</button></div><div className="formGrid">{fields.map((field) => <Field key={field} label={labels[field] ?? field}>{field === "warning_qty" ? <input name={field} type="number" min="0" step="0.001" title="预警值不能为负数" defaultValue={String(editing[field] ?? "0")} /> : <input name={field} defaultValue={String(editing[field] ?? "")} />}</Field>)}</div><div className="formFooter"><button type="submit"><Pencil size={17} />保存修改</button></div></form>}<DataTable title={title} rows={displayRows} actions={(row) => Number(row.enabled) ? <><button className="tableIcon" title={`编辑${title}`} onClick={() => setEditing(rows.find((item) => item.id === row.id) ?? row)}><Pencil size={16} /></button><button className="tableIcon danger" title={`删除${title}`} onClick={() => change(row, 0)}><Ban size={16} /></button></> : <button className="tableIcon" title={`恢复${title}`} onClick={() => change(row, 1)}><RotateCcw size={16} /></button>} /></>;
}

function MaterialTable({ rows, boot, refresh }: { rows: Row[]; boot: Row; refresh: () => void }) {
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState<Row | null>(null);
  const categories = boot.categories ?? [];
  const units = boot.units ?? [];
  const displayRows = rows.map(({ created_at: _created, updated_at: _updated, ...row }) => row);
  async function change(row: Row, enabled: number) {
    try {
      if (enabled) await api(`/materials/${row.id}`, { method: "PUT", body: JSON.stringify({ enabled }) });
      else await api(`/materials/${row.id}`, { method: "DELETE" });
      setMessage(enabled ? `“${row.name}”已恢复启用。` : `“${row.name}”已删除。`);
      refresh();
    } catch (error) { setMessage((error as Error).message); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const form = new FormData(event.currentTarget);
    const body = { name: form.get("name"), category_id: form.get("category_id"), base_unit_id: form.get("base_unit_id"), spec: form.get("spec"), warning_qty: form.get("warning_qty"), enabled: form.get("enabled"), remark: form.get("remark") };
    try { await api(`/materials/${editing.id}`, { method: "PUT", body: JSON.stringify(body) }); setEditing(null); setMessage("物料档案已保存。"); refresh(); } catch (error) { setMessage((error as Error).message); }
  }
  return <>{message && <div className="formMessage">{message}</div>}{editing && <form className="entryForm" onSubmit={save}><div className="formHeader"><h2>编辑物料档案</h2><button className="plain" type="button" onClick={() => setEditing(null)}>关闭</button></div><div className="formGrid"><Field label="物料名称"><input name="name" defaultValue={String(editing.name ?? "")} required /></Field><Field label="物料类型"><Pick name="category_id" items={categories} defaultValue={String(editing.category_id ?? "")} /></Field><Field label="库存单位"><Pick name="base_unit_id" items={units} defaultValue={String(editing.base_unit_id ?? "")} /></Field><Field label="规格"><input name="spec" defaultValue={String(editing.spec ?? "")} /></Field><Field label="预警数量"><input name="warning_qty" type="number" min="0" step="0.001" defaultValue={String(editing.warning_qty ?? "0")} /></Field><Field label="状态"><select name="enabled" defaultValue={String(editing.enabled ?? 1)}><option value="1">启用</option><option value="0">停用</option></select></Field><Field label="备注"><input name="remark" defaultValue={String(editing.remark ?? "")} /></Field></div><div className="formFooter"><button type="submit"><Pencil size={17} />保存修改</button></div></form>}<DataTable title="物料档案" rows={displayRows} actions={(row) => Number(row.enabled) ? <><button className="tableIcon" title="编辑物料档案" onClick={() => setEditing(rows.find((item) => item.id === row.id) ?? row)}><Pencil size={16} /></button><button className="tableIcon danger" title="删除物料档案" onClick={() => change(row, 0)}><Ban size={16} /></button></> : <button className="tableIcon" title="恢复物料档案" onClick={() => change(row, 1)}><RotateCcw size={16} /></button>} /></>;
}

function PurchaseOrderTable({ rows, partners, boot, refresh }: { rows: Row[]; partners: Row[]; boot: Row; refresh: () => void }) {
  const [editing, setEditing] = useState<Row | null>(null);
  const [message, setMessage] = useState("");
  const materials = boot.materials ?? []; const units = boot.units ?? [];
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!editing) return;
    const form = new FormData(event.currentTarget);
    try { await api(`/purchase-orders/${editing.id}`, { method: "PUT", body: JSON.stringify({ supplier_id: form.get("supplier_id"), source_type: form.get("source_type"), order_date: form.get("order_date"), expected_date: form.get("expected_date"), remark: form.get("remark"), items: [{ material_id: form.get("material_id"), qty: form.get("qty"), unit_id: form.get("unit_id"), price: form.get("price") }] }) }); setEditing(null); setMessage("采购订单已修改。"); refresh(); } catch (error) { setMessage((error as Error).message); }
  }
  async function cancel(row: Row) {
    if (!window.confirm(`确认删除采购订单“${row.order_no}”？`)) return;
    try { await api(`/purchase-orders/${row.id}`, { method: "DELETE" }); setMessage("采购订单已删除。"); refresh(); } catch (error) { setMessage((error as Error).message); }
  }
  const suppliers = partners.filter((item) => item.type === "supplier");
  return <>{message && <div className="formMessage">{message}</div>}{editing && <form className="entryForm" onSubmit={save}><div className="formHeader"><h2>编辑采购订单</h2><button type="button" className="plain" onClick={() => setEditing(null)}>关闭</button></div><div className="formGrid"><Field label="供应商"><select name="supplier_id" defaultValue={editing.supplier_id}>{suppliers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="来源"><select name="source_type" defaultValue={editing.source_type}><option>经营备货</option><option>销售订单驱动</option></select></Field><Field label="物料"><Pick name="material_id" items={materials} defaultValue={editing.material_id} /></Field><Field label="数量"><input name="qty" type="number" min="0.001" step="0.001" defaultValue={editing.order_qty ?? ""} required /></Field><Field label="单位"><Pick name="unit_id" items={units} defaultValue={editing.unit_id} /></Field><Field label="单价"><input name="price" type="number" min="0" step="0.01" defaultValue={editing.price ?? ""} required /></Field><Field label="下单日期"><input name="order_date" type="date" defaultValue={editing.order_date} required /></Field><Field label="预计到货"><input name="expected_date" type="date" defaultValue={editing.expected_date ?? ""} /></Field><Field label="备注"><input name="remark" defaultValue={editing.remark ?? ""} /></Field></div><div className="formFooter"><button type="submit"><Pencil size={17} />保存修改</button></div></form>}<DataTable title="采购订单" rows={rows} exportName="purchases" actions={(row) => <><button className="tableIcon" title="编辑采购订单" disabled={row.status === "已取消"} onClick={() => setEditing(row)}><Pencil size={16} /></button><button className="tableIcon danger" title="删除采购订单" disabled={row.status === "已取消"} onClick={() => cancel(row)}><Ban size={16} /></button></>} /></>;
}

function PurchasePaymentTable({ rows, refresh }: { rows: Row[]; refresh: () => void }) {
  const [editing, setEditing] = useState<Row | null>(null); const [message, setMessage] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!editing) return; const form = new FormData(event.currentTarget); try { await api(`/purchase-payments/${editing.id}`, { method: "PUT", body: JSON.stringify({ amount: form.get("amount"), paid_date: form.get("paid_date"), method: form.get("method"), reference_no: form.get("reference_no"), remark: form.get("remark") }) }); setEditing(null); setMessage("付款记录已修改。"); refresh(); } catch (error) { setMessage((error as Error).message); } }
  async function voidPayment(row: Row) { if (!window.confirm(`确认删除付款“${row.payment_no}”？`)) return; try { await api(`/purchase-payments/${row.id}`, { method: "DELETE" }); setMessage("付款已删除，订单付款状态已同步更新。"); refresh(); } catch (error) { setMessage((error as Error).message); } }
  return <>{message && <div className="formMessage">{message}</div>}{editing && <form className="entryForm" onSubmit={save}><div className="formHeader"><h2>编辑采购付款</h2><button type="button" className="plain" onClick={() => setEditing(null)}>关闭</button></div><div className="formGrid"><Field label="付款金额"><input name="amount" type="number" min="0.01" step="0.01" defaultValue={editing.amount} required /></Field><Field label="付款日期"><input name="paid_date" type="date" defaultValue={editing.paid_date} required /></Field><Field label="付款方式"><select name="method" defaultValue={editing.method}><option>转账</option><option>现金</option><option>其他</option></select></Field><Field label="参考号"><input name="reference_no" defaultValue={editing.reference_no ?? ""} /></Field><Field label="备注"><input name="remark" defaultValue={editing.remark ?? ""} /></Field></div><div className="formFooter"><button type="submit"><Pencil size={17} />保存修改</button></div></form>}<DataTable title="采购付款" rows={rows} actions={(row) => <><button className="tableIcon" title="编辑采购付款" onClick={() => setEditing(row)}><Pencil size={16} /></button><button className="tableIcon danger" title="删除采购付款" onClick={() => voidPayment(row)}><Ban size={16} /></button></>} /></>;
}

function UnitConversionTable({ rows, refresh }: { rows: Row[]; refresh: () => void }) {
  const [message, setMessage] = useState("");
  async function disable(row: Row) {
    if (!window.confirm(`确认删除“${row.from_unit_name} → ${row.to_unit_name}”换算关系？`)) return;
    try { await api(`/unit-conversions/${row.id}`, { method: "DELETE" }); setMessage("换算关系已删除。"); refresh(); } catch (error) { setMessage((error as Error).message); }
  }
  return <>{message && <div className="formMessage">{message}</div>}<DataTable title="单位换算关系" rows={rows} actions={(row) => <button className="tableIcon danger" title="删除换算关系" onClick={() => disable(row)}><Ban size={16} /></button>} /></>;
}

function GoodsReceiptTable({ rows, boot, refresh }: { rows: Row[]; boot: Row; refresh: () => void }) {
  const [editing, setEditing] = useState<Row | null>(null); const [message, setMessage] = useState("");
  const materials = boot.materials ?? []; const units = boot.units ?? [];
  async function save(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!editing) return; const form = new FormData(event.currentTarget); try { await api(`/goods-receipts/${editing.id}`, { method: "PUT", body: JSON.stringify({ material_id: form.get("material_id"), batch_no: form.get("batch_no"), qty: form.get("qty"), unit_id: form.get("unit_id"), receipt_date: form.get("receipt_date"), source_type: form.get("source_type"), remark: form.get("remark") }) }); setEditing(null); setMessage("入库记录已修改，库存流水与采购状态已重算。"); refresh(); } catch (error) { setMessage((error as Error).message); } }
  async function voidRow(row: Row) { if (!window.confirm(`确认删除入库“${row.receipt_no}”？`)) return; try { await api(`/goods-receipts/${row.id}`, { method: "DELETE" }); setMessage("入库已删除，库存流水与采购状态已回滚。"); refresh(); } catch (error) { setMessage((error as Error).message); } }
  return <>{message && <div className="formMessage">{message}</div>}{editing && <form className="entryForm" onSubmit={save}><div className="formHeader"><h2>编辑到货入库</h2><button type="button" className="plain" onClick={() => setEditing(null)}>关闭</button></div><div className="formGrid"><Field label="物料"><Pick name="material_id" items={materials} defaultValue={editing.material_id} /></Field><Field label="批次号"><input name="batch_no" defaultValue={editing.batch_no ?? ""} required /></Field><Field label="入库数量"><input name="qty" type="number" min="0.001" step="0.001" defaultValue={editing.qty} required /></Field><Field label="单位"><Pick name="unit_id" items={units} defaultValue={editing.unit_id} /></Field><Field label="入库日期"><input name="receipt_date" type="date" defaultValue={editing.receipt_date} required /></Field><Field label="来源"><select name="source_type" defaultValue={editing.source_type ?? "采购入库"}><option>采购入库</option><option>期初/补录</option></select></Field><Field label="备注"><input name="remark" defaultValue={editing.remark ?? ""} /></Field></div><div className="formFooter"><button type="submit"><Pencil size={17} />保存修改</button></div></form>}<DataTable title="采购入库" rows={rows} actions={(row) => <><button className="tableIcon" title="编辑到货入库" onClick={() => setEditing(row)}><Pencil size={16} /></button><button className="tableIcon danger" title="删除到货入库" onClick={() => voidRow(row)}><Ban size={16} /></button></>} /></>;
}

function SalesOrderTable({ rows, partners, boot, refresh }: { rows: Row[]; partners: Row[]; boot: Row; refresh: () => void }) {
  const [editing, setEditing] = useState<Row | null>(null); const [message, setMessage] = useState("");
  const customers = partners.filter((item) => item.type === "customer");
  const materials = boot.materials ?? []; const units = boot.units ?? [];
  async function save(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!editing) return; const form = new FormData(event.currentTarget); try { await api(`/sales-orders/${editing.id}`, { method: "PUT", body: JSON.stringify({ customer_id: form.get("customer_id"), order_date: form.get("order_date"), expected_date: form.get("expected_date"), remark: form.get("remark"), items: [{ material_id: form.get("material_id"), qty: form.get("qty"), unit_id: form.get("unit_id"), price: form.get("price") }] }) }); setEditing(null); setMessage("销售订单已修改。"); refresh(); } catch (error) { setMessage((error as Error).message); } }
  async function cancel(row: Row) { if (!window.confirm(`确认删除销售订单“${row.order_no}”？`)) return; try { await api(`/sales-orders/${row.id}`, { method: "DELETE" }); setMessage("销售订单已删除。"); refresh(); } catch (error) { setMessage((error as Error).message); } }
  return <>{message && <div className="formMessage">{message}</div>}{editing && <form className="entryForm" onSubmit={save}><div className="formHeader"><h2>编辑销售订单</h2><button type="button" className="plain" onClick={() => setEditing(null)}>关闭</button></div><div className="formGrid"><Field label="客户"><Pick name="customer_id" items={customers} defaultValue={editing.customer_id} /></Field><Field label="物料"><Pick name="material_id" items={materials.filter((m: Row) => m.category_name !== "原材料")} defaultValue={editing.material_id} /></Field><Field label="数量"><input name="qty" type="number" min="0.001" step="0.001" defaultValue={editing.order_qty ?? ""} required /></Field><Field label="单位"><Pick name="unit_id" items={units} defaultValue={editing.unit_id} /></Field><Field label="单价"><input name="price" type="number" min="0" step="0.01" defaultValue={editing.price ?? ""} required /></Field><Field label="下单日期"><input name="order_date" type="date" defaultValue={editing.order_date} required /></Field><Field label="预计交付"><input name="expected_date" type="date" defaultValue={editing.expected_date ?? ""} /></Field><Field label="备注"><input name="remark" defaultValue={editing.remark ?? ""} /></Field></div><div className="formFooter"><button type="submit"><Pencil size={17} />保存修改</button></div></form>}<DataTable title="销售订单" rows={rows} exportName="sales" actions={(row) => <><button className="tableIcon" title="编辑销售订单" disabled={row.status === "已取消"} onClick={() => setEditing(row)}><Pencil size={16} /></button><button className="tableIcon danger" title="删除销售订单" disabled={row.status === "已取消"} onClick={() => cancel(row)}><Ban size={16} /></button></>} /></>;
}

function ProductionTaskTable({ rows, boot, sales, refresh }: { rows: Row[]; boot: Row; sales: Row[]; refresh: () => void }) {
  const [editing, setEditing] = useState<Row | null>(null); const [message, setMessage] = useState("");
  const materials = boot.materials ?? []; const units = boot.units ?? []; const product = materials.find((m: Row) => m.category_name === "成品") ?? materials[0]; const raw = materials.find((m: Row) => m.category_name === "原材料") ?? materials[0];
  async function save(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!editing) return; const form = new FormData(event.currentTarget); try { await api(`/production-tasks/${editing.id}`, { method: "PUT", body: JSON.stringify({ sales_order_id: form.get("sales_order_id") || null, production_type: form.get("production_type"), product_id: form.get("product_id"), plan_qty: form.get("plan_qty"), unit_id: form.get("unit_id"), plan_date: form.get("plan_date"), remark: form.get("remark"), planned_inputs: [{ material_id: form.get("planned_raw_id"), qty: form.get("planned_raw_qty"), unit_id: form.get("planned_raw_unit_id") }] }) }); setEditing(null); setMessage("生产计划已修改。"); refresh(); } catch (error) { setMessage((error as Error).message); } }
  async function cancel(row: Row) { if (!window.confirm(`确认删除生产计划“${row.task_no}”？`)) return; try { await api(`/production-tasks/${row.id}`, { method: "DELETE" }); setMessage("生产计划已删除。"); refresh(); } catch (error) { setMessage((error as Error).message); } }
  const planned = editing ? JSON.parse(String(editing.planned_inputs_json ?? "[]"))[0] ?? {} : {};
  return <>{message && <div className="formMessage">{message}</div>}{editing && <form className="entryForm" onSubmit={save}><div className="formHeader"><h2>编辑生产计划</h2><button type="button" className="plain" onClick={() => setEditing(null)}>关闭</button></div><div className="formGrid"><Field label="关联销售订单"><Pick name="sales_order_id" items={sales} valueKey="id" labelKey="order_no" defaultValue={editing.sales_order_id ?? ""} required={false} /></Field><Field label="生产类型"><select name="production_type" defaultValue={editing.production_type}><option>库存备货</option><option>销售驱动</option></select></Field><Field label="产品"><Pick name="product_id" items={materials.filter((m: Row) => m.category_name !== "原材料")} defaultValue={editing.product_id ?? product?.id} /></Field><Field label="计划数量"><input name="plan_qty" type="number" min="0.001" step="0.001" defaultValue={editing.plan_qty} required /></Field><Field label="单位"><Pick name="unit_id" items={units} defaultValue={editing.unit_id} /></Field><Field label="计划日期"><input name="plan_date" type="date" defaultValue={editing.plan_date} required /></Field><Field label="计划原材料"><Pick name="planned_raw_id" items={materials.filter((m: Row) => m.category_name === "原材料")} defaultValue={planned.material_id ?? raw?.id} /></Field><Field label="计划原料数量"><input name="planned_raw_qty" type="number" min="0.001" step="0.001" defaultValue={planned.qty ?? "100"} required /></Field><Field label="计划原料单位"><Pick name="planned_raw_unit_id" items={units} defaultValue={planned.unit_id ?? raw?.base_unit_id} /></Field><Field label="备注"><input name="remark" defaultValue={editing.remark ?? ""} /></Field></div><div className="formFooter"><button type="submit"><Pencil size={17} />保存修改</button></div></form>}<DataTable title="生产计划" rows={rows} actions={(row) => <><button className="tableIcon" title="编辑生产计划" disabled={row.status === "已取消"} onClick={() => setEditing(row)}><Pencil size={16} /></button><button className="tableIcon danger" title="删除生产计划" disabled={row.status === "已取消"} onClick={() => cancel(row)}><Ban size={16} /></button></>} /></>;
}

function ProductionBatchTable({ rows, boot, tasks, refresh }: { rows: Row[]; boot: Row; tasks: Row[]; refresh: () => void }) {
  const [editing, setEditing] = useState<Row | null>(null); const [message, setMessage] = useState("");
  const materials = boot.materials ?? []; const units = boot.units ?? []; const raw = materials.find((m: Row) => m.category_name === "原材料") ?? materials[0]; const product = materials.find((m: Row) => m.category_name === "成品") ?? materials[0];
  async function save(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!editing) return; const form = new FormData(event.currentTarget); const output = materials.find((m: Row) => m.id === form.get("output_material_id")) ?? product; try { await api(`/production-batches/${editing.id}`, { method: "PUT", body: JSON.stringify({ task_id: form.get("task_id"), production_date: form.get("production_date"), loss_note: form.get("loss_note"), inputs: [{ material_id: form.get("input_material_id"), qty: form.get("input_qty"), unit_id: form.get("input_unit_id") }], outputs: [{ material_id: output.id, qty: form.get("output_qty"), unit_id: form.get("output_unit_id"), output_type: materialKind(String(output.category_name)) }] }) }); setEditing(null); setMessage("生产批次已修改，投入产出流水已重算。"); refresh(); } catch (error) { setMessage((error as Error).message); } }
  async function voidRow(row: Row) { if (!window.confirm(`确认删除生产批次“${row.batch_no}”？`)) return; try { await api(`/production-batches/${row.id}`, { method: "DELETE" }); setMessage("生产批次已删除，原料出库与成品入库流水已回滚。"); refresh(); } catch (error) { setMessage((error as Error).message); } }
  const input = editing ? JSON.parse(String(editing.inputs_json ?? "[]"))[0] ?? {} : {};
  const output = editing ? JSON.parse(String(editing.outputs_json ?? "[]"))[0] ?? {} : {};
  return <>{message && <div className="formMessage">{message}</div>}{editing && <form className="entryForm" onSubmit={save}><div className="formHeader"><h2>编辑生产批次</h2><button type="button" className="plain" onClick={() => setEditing(null)}>关闭</button></div><div className="formGrid"><Field label="生产任务"><Pick name="task_id" items={tasks.filter((task) => task.status !== "已取消")} valueKey="id" labelKey="task_no" defaultValue={editing.task_id} /></Field><Field label="投入物料"><Pick name="input_material_id" items={materials.filter((m: Row) => m.category_name === "原材料")} defaultValue={input.material_id ?? raw?.id} /></Field><Field label="投入数量"><input name="input_qty" type="number" min="0.001" step="0.001" defaultValue={input.qty ?? ""} required /></Field><Field label="投入单位"><Pick name="input_unit_id" items={units} defaultValue={input.unit_id ?? raw?.base_unit_id} /></Field><Field label="产出物料"><Pick name="output_material_id" items={materials.filter((m: Row) => m.category_name !== "原材料")} defaultValue={output.material_id ?? product?.id} /></Field><Field label="产出数量"><input name="output_qty" type="number" min="0.001" step="0.001" defaultValue={output.qty ?? ""} required /></Field><Field label="产出单位"><Pick name="output_unit_id" items={units} defaultValue={output.unit_id ?? product?.base_unit_id} /></Field><Field label="生产日期"><input name="production_date" type="date" defaultValue={editing.production_date} required /></Field><Field label="备注"><input name="loss_note" defaultValue={editing.loss_note ?? ""} /></Field></div><div className="formFooter"><button type="submit"><Pencil size={17} />保存修改</button></div></form>}<DataTable title="生产批次" rows={rows} actions={(row) => <><button className="tableIcon" title="编辑生产批次" onClick={() => setEditing(row)}><Pencil size={16} /></button><button className="tableIcon danger" title="删除生产批次" onClick={() => voidRow(row)}><Ban size={16} /></button></>} /></>;
}

function DeliveryOrderTable({ rows, boot, refresh }: { rows: Row[]; boot: Row; refresh: () => void }) {
  const [editing, setEditing] = useState<Row | null>(null); const [message, setMessage] = useState("");
  const materials = (boot.materials ?? []).filter((m: Row) => m.category_name !== "原材料"); const units = boot.units ?? [];
  async function save(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!editing) return; const form = new FormData(event.currentTarget); try { await api(`/delivery-orders/${editing.id}`, { method: "PUT", body: JSON.stringify({ material_id: form.get("material_id"), batch_no: form.get("batch_no"), qty: form.get("qty"), unit_id: form.get("unit_id"), delivery_date: form.get("delivery_date") }) }); setEditing(null); setMessage("交付记录已修改，库存与销售状态已重算。"); refresh(); } catch (error) { setMessage((error as Error).message); } }
  async function voidRow(row: Row) { if (!window.confirm(`确认删除交付“${row.delivery_no}”？`)) return; try { await api(`/delivery-orders/${row.id}`, { method: "DELETE" }); setMessage("交付已删除，库存流水与销售状态已回滚。"); refresh(); } catch (error) { setMessage((error as Error).message); } }
  return <>{message && <div className="formMessage">{message}</div>}{editing && <form className="entryForm" onSubmit={save}><div className="formHeader"><h2>编辑销售交付</h2><button type="button" className="plain" onClick={() => setEditing(null)}>关闭</button></div><div className="formGrid"><Field label="成品物料"><Pick name="material_id" items={materials} defaultValue={editing.material_id} /></Field><Field label="成品批次"><input name="batch_no" defaultValue={editing.batch_no ?? "总量出库"} required /></Field><Field label="交付数量"><input name="qty" type="number" min="0.001" step="0.001" defaultValue={editing.qty} required /></Field><Field label="单位"><Pick name="unit_id" items={units} defaultValue={editing.unit_id} /></Field><Field label="交付日期"><input name="delivery_date" type="date" defaultValue={editing.delivery_date} required /></Field></div><div className="formFooter"><button type="submit"><Pencil size={17} />保存修改</button></div></form>}<DataTable title="销售交付" rows={rows} actions={(row) => <><button className="tableIcon" title="编辑销售交付" onClick={() => setEditing(row)}><Pencil size={16} /></button><button className="tableIcon danger" title="删除销售交付" onClick={() => voidRow(row)}><Ban size={16} /></button></>} /></>;
}

function SalesReceiptTable({ rows, refresh }: { rows: Row[]; refresh: () => void }) {
  const [editing, setEditing] = useState<Row | null>(null); const [message, setMessage] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!editing) return; const form = new FormData(event.currentTarget); try { await api(`/sales-receipts/${editing.id}`, { method: "PUT", body: JSON.stringify({ amount: form.get("amount"), received_date: form.get("received_date"), method: form.get("method"), reference_no: form.get("reference_no"), remark: form.get("remark") }) }); setEditing(null); setMessage("收款记录已修改，销售收款状态已重算。"); refresh(); } catch (error) { setMessage((error as Error).message); } }
  async function voidRow(row: Row) { if (!window.confirm(`确认删除收款“${row.receipt_no}”？`)) return; try { await api(`/sales-receipts/${row.id}`, { method: "DELETE" }); setMessage("收款已删除，销售收款状态已回滚。"); refresh(); } catch (error) { setMessage((error as Error).message); } }
  return <>{message && <div className="formMessage">{message}</div>}{editing && <form className="entryForm" onSubmit={save}><div className="formHeader"><h2>编辑销售收款</h2><button type="button" className="plain" onClick={() => setEditing(null)}>关闭</button></div><div className="formGrid"><Field label="收款金额"><input name="amount" type="number" min="0.01" step="0.01" defaultValue={editing.amount} required /></Field><Field label="收款日期"><input name="received_date" type="date" defaultValue={editing.received_date} required /></Field><Field label="收款方式"><select name="method" defaultValue={editing.method}><option>转账</option><option>现金</option><option>其他</option></select></Field><Field label="参考号"><input name="reference_no" defaultValue={editing.reference_no ?? ""} /></Field><Field label="备注"><input name="remark" defaultValue={editing.remark ?? ""} /></Field></div><div className="formFooter"><button type="submit"><Pencil size={17} />保存修改</button></div></form>}<DataTable title="销售收款" rows={rows} actions={(row) => <><button className="tableIcon" title="编辑销售收款" onClick={() => setEditing(row)}><Pencil size={16} /></button><button className="tableIcon danger" title="删除销售收款" onClick={() => voidRow(row)}><Ban size={16} /></button></>} /></>;
}

function InventoryLedgerTable({ rows, refresh }: { rows: Row[]; refresh: () => void }) {
  const [message, setMessage] = useState("库存台账由业务单据生成；采购、生产、交付流水请回到对应子模块编辑或删除。");
  async function voidOpening(row: Row) {
    if (row.source_type !== "goods_receipt") { setMessage("该流水来自采购、生产或交付，请在对应业务子模块处理。"); return; }
    if (!window.confirm(`确认删除库存流水来源“${row.flow_no}”？`)) return;
    try { await api(`/goods-receipts/${row.source_id}`, { method: "DELETE" }); setMessage("补录/入库来源已删除，库存台账已回滚。"); refresh(); } catch (error) { setMessage((error as Error).message); }
  }
  return <>{message && <div className="formMessage">{message}</div>}<DataTable title="库存台账" rows={rows} exportName="inventory" actions={(row) => <button className="tableIcon danger" title="删除来源单据" onClick={() => voidOpening(row)}><Ban size={16} /></button>} /></>;
}

function InventorySummaryTable({ title, rows, onLedger }: { title: string; rows: Row[]; onLedger: () => void }) {
  const [material, setMaterial] = useState("");
  const summaryRows: Row[] = Array.from(rows.reduce<Map<string, Row>>((map, row) => {
    const key = `${row.material_id}:${row.base_unit}`;
    const current = map.get(key) ?? { material_id: row.material_id, material_name: row.material_name, category_name: row.category_name, base_qty: 0, base_unit: row.base_unit, flow_date: row.flow_date };
    current.base_qty += Number(row.base_qty ?? 0);
    if (row.flow_date && (!current.flow_date || String(row.flow_date) > String(current.flow_date))) current.flow_date = row.flow_date;
    map.set(key, current);
    return map;
  }, new Map<string, Row>()).values()).filter((row) => Math.abs(Number(row.base_qty ?? 0)) > 0.0001).sort((a, b) => String(a.material_name ?? "").localeCompare(String(b.material_name ?? ""), "zh-CN", { numeric: true }));
  const materialOptions = Array.from(new Set(summaryRows.map((row) => String(row.material_name ?? "")).filter(Boolean))).sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true }));
  const filtered = summaryRows.filter((row) => !material || row.material_name === material);
  const total = filtered.reduce((sum, row) => sum + Number(row.base_qty ?? 0), 0);
  const unit = String(filtered[0]?.base_unit ?? "");
  return <><section className="stockMonitor"><div className="stockHead"><div><h2 title="库存余额按物料汇总；调整或删除请查看来源流水。">{title}实时监管</h2><span>按物料汇总当前剩余库存</span></div><label>具体物料<select value={material} onChange={(event) => setMaterial(event.target.value)}><option value="">全部物料</option>{materialOptions.map((item) => <option key={item}>{item}</option>)}</select></label></div><div className="stockMetrics"><div><b>{materialOptions.length}</b><span>物料种类</span></div><div><b>{filtered.length}</b><span>物料条目</span></div><div><b>{total.toFixed(3)}</b><span>当前存量{unit ? `（${unit}）` : ""}</span></div></div><div className="stockBars">{filtered.map((row) => <div key={`${row.material_id}:${row.base_unit}`}><span>{row.material_name}</span><i style={{ width: `${Math.max(4, Math.min(100, Number(row.base_qty ?? 0) / Math.max(total, 1) * 100))}%` }} /><b>{Number(row.base_qty ?? 0).toFixed(3)} {row.base_unit}</b></div>)}</div></section><DataTable title={title} rows={filtered} exportName="inventory" actions={() => <button className="tableIcon" title="查看来源流水" onClick={onLedger}><Database size={16} /></button>} /></>;
}

function CreatePanel({ active, subview, boot, purchases, sales, tasks, inventory, refresh }: { active: string; subview: string; boot: Row; purchases: Row[]; sales: Row[]; tasks: Row[]; inventory: Row[]; refresh: () => void }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState("");
  const [message, setMessage] = useState("");
  const [unitHasConversion, setUnitHasConversion] = useState(false);
  const [purchaseSourceType, setPurchaseSourceType] = useState("经营备货");
  const [selectedPurchaseId, setSelectedPurchaseId] = useState("");
  const [selectedPaymentPurchaseId, setSelectedPaymentPurchaseId] = useState("");
  const [selectedTaskSaleId, setSelectedTaskSaleId] = useState("");
  const [selectedBatchTaskId, setSelectedBatchTaskId] = useState("");
  const [selectedInputMaterialId, setSelectedInputMaterialId] = useState("");
  const [selectedDeliverySaleId, setSelectedDeliverySaleId] = useState("");
  const [selectedReceiptSaleId, setSelectedReceiptSaleId] = useState("");
  const [deliveryBatchRows, setDeliveryBatchRows] = useState([0]);
  const date = businessToday();
  const categories = boot.categories ?? [];
  const units = boot.units ?? [];
  const materials = boot.materials ?? [];
  const partners = boot.partners ?? [];
  const raw = materials.find((m: Row) => m.category_name === "原材料") ?? materials[0];
  const product = materials.find((m: Row) => m.category_name === "成品") ?? materials[0];
  const supplier = partners.find((p: Row) => p.type === "supplier");
  const customer = partners.find((p: Row) => p.type === "customer");
  const unitFor = (material: Row) => units.find((u: Row) => u.id === material?.base_unit_id) ?? units[0];
  const unfinishedSales = sales.filter((sale) => sale.status !== "已完成" && sale.status !== "已取消");
  const deliverableSales = sales.filter((sale) => sale.status !== "已取消" && sale.delivery_status !== "全部发货");
  const receivableSales = sales.filter((sale) => sale.status !== "已取消" && sale.receipt_status !== "已收款");
  const receivablePurchases = purchases.filter((order) => order.status !== "已取消" && order.arrival_status !== "全部到货");
  const payablePurchases = purchases.filter((order) => order.status !== "已取消" && order.payment_status !== "已付款");
  const selectedPurchase = receivablePurchases.find((order) => String(order.id) === selectedPurchaseId) ?? receivablePurchases[0];
  const selectedPaymentPurchase = payablePurchases.find((order) => String(order.id) === selectedPaymentPurchaseId) ?? payablePurchases[0];
  const selectedTaskSale = selectedTaskSaleId ? (unfinishedSales.find((order) => String(order.id) === selectedTaskSaleId) ?? null) : null;
  const activeTasks = tasks.filter((task) => task.status !== "已取消");
  const selectedBatchTask = activeTasks.find((task) => String(task.id) === selectedBatchTaskId) ?? activeTasks[0];
  const selectedInputMaterial = materials.find((m: Row) => m.id === (selectedInputMaterialId || raw?.id)) ?? raw;
  const inputStockRows = inventory.filter((row) => row.material_id === selectedInputMaterial?.id);
  const inputStockQty = inputStockRows.reduce((sum, row) => sum + Number(row.base_qty ?? 0), 0);
  const inputStockUnit = inputStockRows[0]?.base_unit ?? unitFor(selectedInputMaterial)?.symbol ?? "";
  const selectedDeliverySale = deliverableSales.find((order) => String(order.id) === selectedDeliverySaleId) ?? deliverableSales[0];
  const selectedReceiptSale = receivableSales.find((order) => String(order.id) === selectedReceiptSaleId) ?? receivableSales[0];
  const deliveryMaterial = materials.find((m: Row) => m.id === selectedDeliverySale?.material_id) ?? product;
  const deliveryBatches = inventory.filter((x) => x.category_name !== "原材料" && Number(x.base_qty) > 0 && (!selectedDeliverySale?.material_id || x.material_id === selectedDeliverySale.material_id));
  const options: Record<string, { id: string; label: string }[]> = {
    物料类型: [{ id: "category", label: "物料类型" }], 单位: [{ id: "unit", label: "单位" }], 物料档案: [{ id: "material", label: "物料" }], 供应商: [{ id: "supplier", label: "供应商" }], 客户: [{ id: "customer", label: "客户" }],
    采购订单: [{ id: "purchase", label: "采购订单" }], 到货入库: [{ id: "goods", label: "到货入库" }], 采购付款: [{ id: "payment", label: "采购付款" }],
    生产计划: [{ id: "task", label: "生产计划" }], 生产批次: [{ id: "batch", label: "生产批次" }],
    销售订单: [{ id: "sales", label: "销售订单" }], 销售交付: [{ id: "delivery", label: "销售出库" }], 销售收款: [{ id: "receipt", label: "销售收款" },],
    原材料库存: [{ id: "opening", label: "期初/补录入库" }], 成品库存: [{ id: "opening", label: "期初/补录入库" }], 库存台账: [{ id: "opening", label: "期初/补录入库" }]
  };
  const actions = options[subview] ?? [];
  if (!actions.length) return null;
  const selected = mode || actions[0].id;
  const inventoryDefault = subview === "成品库存" ? product : raw;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "");
    const values = (name: string) => form.getAll(name).map((item) => String(item)).filter(Boolean);
    const materialById = (materialId: string) => materials.find((m: Row) => m.id === materialId) ?? raw;
    try {
      let path = "";
      let body: Row = {};
      if (selected === "category") { path = "/categories"; body = { name: value("name"), description: value("description") || "现场新增" }; }
      if (selected === "unit") { path = "/units"; body = { name: value("name"), symbol: value("symbol") || value("name"), unit_group: value("group") || "自定义" }; }
      if (selected === "material") { path = "/materials"; body = { name: value("name"), category_id: value("category_id"), base_unit_id: value("unit_id"), spec: value("spec"), warning_qty: value("warning") || "0", remark: "现场新增" }; }
      if (selected === "supplier" || selected === "customer") { path = "/partners"; body = { type: selected, name: value("name"), contact: value("contact"), phone: value("phone"), address: value("address"), category_note: value("category_note"), enabled: value("enabled"), remark: value("remark") }; }
      if (selected === "purchase") { const m = materialById(value("material_id")); path = "/purchase-orders"; body = { supplier_id: value("supplier_id"), source_type: value("source_type"), sales_order_id: value("sales_order_id") || null, order_date: value("date"), expected_date: value("expected"), remark: value("remark"), items: [{ material_id: m.id, qty: value("qty"), unit_id: value("unit_id"), price: value("price") }] }; }
      if (selected === "goods" || selected === "opening") { const m = materialById(value("material_id")); path = "/goods-receipts"; body = { purchase_order_id: selected === "goods" ? value("order_id") : null, supplier_id: selected === "goods" ? value("supplier_id") : null, material_id: m.id, batch_no: value("batch"), qty: value("qty"), unit_id: value("unit_id"), receipt_date: value("date"), source_type: selected === "opening" ? "期初/补录" : "采购入库", remark: value("remark") || (selected === "opening" ? "期初/补录入库" : "") }; }
      if (selected === "payment") { path = "/purchase-payments"; body = { purchase_order_id: value("order_id"), amount: value("amount"), paid_date: value("date"), method: value("method"), reference_no: value("reference"), remark: value("remark") }; }
      if (selected === "sales") { const m = materialById(value("material_id")); path = "/sales-orders"; body = { customer_id: value("customer_id"), order_date: value("date"), expected_date: value("expected"), remark: value("remark"), items: [{ material_id: m.id, qty: value("qty"), unit_id: value("unit_id"), price: value("price") }] }; }
      if (selected === "task") { const m = materialById(value("material_id")); const rawMaterial = materialById(value("planned_raw_id")); path = "/production-tasks"; body = { sales_order_id: value("sales_order_id") || null, production_type: value("production_type"), product_id: m.id, plan_qty: value("qty"), unit_id: value("unit_id"), plan_date: value("date"), remark: value("remark"), planned_inputs: [{ material_id: rawMaterial.id, qty: value("planned_raw_qty"), unit_id: value("planned_raw_unit_id") }] }; }
      if (selected === "batch") { const input = materialById(value("input_material_id")); const output = materialById(value("output_material_id")); path = "/production-batches"; body = { task_id: value("task_id"), production_date: value("date"), loss_note: value("loss"), inputs: [{ material_id: input.id, qty: value("input_qty"), unit_id: value("input_unit_id") }], outputs: [{ material_id: output.id, qty: value("output_qty"), unit_id: value("output_unit_id"), output_type: materialKind(String(output.category_name)) }] }; }
      if (selected === "delivery") { const selectedBatches = values("batch"); path = "/delivery-orders"; body = { sales_order_id: value("sales_order_id"), material_id: value("material_id"), batch_no: selectedBatches.length ? selectedBatches.join("，") : "总量出库", qty: value("qty"), unit_id: value("unit_id"), delivery_date: value("date") }; }
      if (selected === "receipt") { path = "/sales-receipts"; body = { sales_order_id: value("sales_order_id"), amount: value("amount"), received_date: value("date"), method: value("method"), reference_no: value("reference"), remark: value("remark") }; }
      const created = await api(path, { method: "POST", body: JSON.stringify(body) });
      if (selected === "unit" && form.get("conversion_enabled") === "on") {
        await api("/unit-conversions", { method: "POST", body: JSON.stringify({ from_unit_id: created.id, to_unit_id: value("reference_unit_id"), from_qty: value("new_unit_qty"), to_qty: value("reference_unit_qty") }) });
      }
      setMessage("已保存并写入审计记录。"); setOpen(false); refresh();
    } catch (error) { setMessage((error as Error).message); }
  };
  const Select = ({ name, items, valueKey = "id", labelKey = "name", defaultValue }: { name: string; items: Row[]; valueKey?: string; labelKey?: string; defaultValue?: string }) => <select name={name} defaultValue={defaultValue} required>{items.map((item) => <option key={String(item[valueKey])} value={String(item[valueKey])}>{String(item[labelKey] ?? item[valueKey])}</option>)}</select>;
  const CommonDate = () => <Field label="日期"><input name="date" type="date" defaultValue={date} required /></Field>;
  const MaterialLine = ({ keyName = "material_id", defaultMaterial = raw, defaultQty = "100" }: { keyName?: string; defaultMaterial?: Row; defaultQty?: string }) => <><Field label="物料"><Select name={keyName} items={materials} defaultValue={String(defaultMaterial?.id ?? "")} /></Field><Field label="数量"><input name="qty" type="number" min="0.001" step="0.001" defaultValue={defaultQty} placeholder="必须大于 0" title="数量必须是大于 0 的数字" required /></Field><Field label="单位"><Select name="unit_id" items={units} defaultValue={String(unitFor(defaultMaterial)?.id ?? "")} /></Field></>;
  const money = (value: unknown) => Number(value ?? 0).toFixed(2);
  const qty = (value: unknown) => Number(value ?? 0).toFixed(3);
  const addDeliveryBatchRow = () => setDeliveryBatchRows((rows) => [...rows, Math.max(0, ...rows) + 1]);
  const removeDeliveryBatchRow = (rowKey: number) => setDeliveryBatchRows((rows) => rows.filter((row) => row !== rowKey));
  return <section className="createBar"><div className="actionSet">{actions.map((action) => <button key={action.id} className="iconText" title={`新增${action.label}`} onClick={() => { const sameAction = open && selected === action.id; setMode(action.id); if (action.id === "delivery") setDeliveryBatchRows([0]); if (action.id === "batch") { setSelectedBatchTaskId(String(activeTasks[0]?.id ?? "")); setSelectedInputMaterialId(String(raw?.id ?? "")); } setOpen(!sameAction); setMessage(""); }}><CirclePlus size={17} />新增{action.label}</button>)}</div>{message && <span className="formMessage">{message}</span>}
    {open && <form className="entryForm" onSubmit={submit}><div className="formHeader"><h2>新增{actions.find((x) => x.id === selected)?.label}</h2><button type="button" className="plain" onClick={() => setOpen(false)}>关闭</button></div><div className="formGrid">
      {selected === "category" && <><Field label="物料类型名称"><input name="name" placeholder="例如：包材" required /></Field><Field label="说明"><input name="description" placeholder="用于区分物料用途" /></Field></>}
      {selected === "unit" && <><Field label="单位名称"><input name="name" placeholder="例如：桶" required /></Field><Field label="单位符号"><input name="symbol" placeholder="例如：桶" /></Field><Field label="单位分类"><select name="group"><option value="自定义">自定义</option><option value="重量">重量</option><option value="容量">容量</option><option value="数量">数量</option></select></Field><label className="conversionToggle"><input type="checkbox" name="conversion_enabled" checked={unitHasConversion} onChange={(event) => setUnitHasConversion(event.target.checked)} />与现有单位建立换算</label>{unitHasConversion && <div className="conversionPair"><div><b>已有单位</b><Field label="单位"><Select name="reference_unit_id" items={units} /></Field><Field label="数量"><input name="reference_unit_qty" type="number" min="0.001" step="0.001" defaultValue="1" required /></Field></div><div><b>新增单位</b><Field label="单位"><input value="本次新增单位" readOnly /></Field><Field label="数量"><input name="new_unit_qty" type="number" min="0.001" step="0.001" defaultValue="1" required /></Field></div></div>}</>}
      {selected === "material" && <><Field label="物料名称"><input name="name" placeholder="例如：菜籽油" required /></Field><Field label="物料类型"><Select name="category_id" items={categories} /></Field><Field label="计量单位"><Select name="unit_id" items={units} /></Field><Field label="规格"><input name="spec" placeholder="例如：5L/桶" /></Field><Field label="库存预警值"><input name="warning" type="number" min="0" step="0.001" defaultValue="0" placeholder="不能为负数" title="库存预警值不能为负数" /></Field></>}
      {(selected === "supplier" || selected === "customer") && <><Field label={selected === "supplier" ? "供应商名称" : "客户名称"}><input name="name" required /></Field><Field label="联系人"><input name="contact" /></Field><Field label="联系电话"><input name="phone" /></Field><Field label="地址"><input name="address" placeholder="例如：本地" /></Field><Field label="主营类型"><input name="category_note" placeholder={selected === "supplier" ? "例如：原材料" : "例如：团购/批发"} /></Field><Field label="状态"><select name="enabled" defaultValue="1"><option value="1">启用</option><option value="0">停用</option></select></Field><Field label="备注"><input name="remark" placeholder="补充说明" /></Field></>}
      {selected === "purchase" && <><Field label="供应商"><Select name="supplier_id" items={partners.filter((p: Row) => p.type === "supplier")} /></Field><Field label="来源"><select name="source_type" value={purchaseSourceType} onChange={(event) => setPurchaseSourceType(event.target.value)}><option>经营备货</option><option>销售订单驱动</option></select></Field>{purchaseSourceType === "销售订单驱动" && <OrderPicker name="sales_order_id" label="关联销售订单" orders={unfinishedSales} required={false} />}<MaterialLine defaultMaterial={raw} /><Field label="单价"><input name="price" type="number" min="0" step="0.01" defaultValue="4.80" required /></Field><CommonDate /><Field label="预计到货"><input name="expected" type="date" defaultValue={date} /></Field><Field label="备注"><input name="remark" /></Field></>}
      {(selected === "goods" || selected === "opening") && <>{selected === "goods" && <><OrderPicker name="order_id" label="采购订单" orders={receivablePurchases} onChange={setSelectedPurchaseId} /><input type="hidden" name="supplier_id" value={String(selectedPurchase?.supplier_id ?? "")} /><input type="hidden" name="material_id" value={String(selectedPurchase?.material_id ?? "")} /><input type="hidden" name="unit_id" value={String(selectedPurchase?.unit_id ?? "")} /><div className="readonlyInfo"><span>供应商：{selectedPurchase?.supplier_name ?? "-"}</span><span>物料：{selectedPurchase?.material_name ?? "-"}</span><span>待入库：{Number(selectedPurchase?.remaining_qty ?? 0).toFixed(3)} {selectedPurchase?.unit ?? ""}</span></div><Field label="本次入库数量"><input name="qty" type="number" min="0.001" step="0.001" defaultValue={String(selectedPurchase?.remaining_qty ?? 100)} required /></Field></>}{selected === "opening" && <MaterialLine defaultMaterial={inventoryDefault} />}<CommonDate /><Field label="备注"><input name="remark" required={selected === "opening"} /></Field></>}
      {selected === "payment" && <><OrderPicker name="order_id" label="采购订单" orders={payablePurchases} onChange={setSelectedPaymentPurchaseId} /><div className="readonlyInfo"><span>应付：{money(selectedPaymentPurchase?.total_amount)} 元</span><span>已付：{money(selectedPaymentPurchase?.paid_amount)} 元</span><span>未付：{money(selectedPaymentPurchase?.unpaid_amount)} 元</span></div><Field label="付款金额"><input key={`pay-amount:${selectedPaymentPurchase?.id ?? "none"}`} name="amount" type="number" min="0.01" step="0.01" defaultValue={String(selectedPaymentPurchase?.unpaid_amount ?? "")} required /></Field><CommonDate /><Field label="付款方式"><select name="method"><option>转账</option><option>现金</option><option>其他</option></select></Field><Field label="参考号"><input name="reference" /></Field><Field label="备注"><input name="remark" /></Field></>}
      {selected === "sales" && <><Field label="客户"><Select name="customer_id" items={partners.filter((p: Row) => p.type === "customer")} /></Field><MaterialLine defaultMaterial={product} /><Field label="单价"><input name="price" type="number" min="0" step="0.01" defaultValue="16" required /></Field><CommonDate /><Field label="预计交付"><input name="expected" type="date" defaultValue={date} /></Field><Field label="备注"><input name="remark" /></Field></>}
      {selected === "task" && <><OrderPicker name="sales_order_id" label="关联销售订单" orders={unfinishedSales} required={false} onChange={setSelectedTaskSaleId} />{selectedTaskSale && <div className="readonlyInfo"><span>客户：{selectedTaskSale.customer_name ?? "-"}</span><span>产品：{selectedTaskSale.material_name ?? "-"}</span><span>订单数量：{qty(selectedTaskSale.order_qty)} {selectedTaskSale.unit ?? ""}</span><span>已安排：{qty(selectedTaskSale.planned_qty)} {selectedTaskSale.unit ?? ""}</span><span>已生产：{qty(selectedTaskSale.produced_qty)} {selectedTaskSale.unit ?? ""}</span><span>待安排：{qty(selectedTaskSale.remaining_plan_qty)} {selectedTaskSale.unit ?? ""}</span></div>}<Field label="生产类型"><select name="production_type" defaultValue={selectedTaskSale ? "销售驱动" : "库存备货"}><option>库存备货</option><option>销售驱动</option></select></Field><MaterialLine key={`task:${selectedTaskSale?.id ?? "stock"}`} defaultMaterial={materials.find((m: Row) => m.id === selectedTaskSale?.material_id) ?? product} defaultQty={String(selectedTaskSale?.remaining_plan_qty || selectedTaskSale?.order_qty || 100)} /><Field label="计划原材料"><Select name="planned_raw_id" items={materials.filter((m: Row) => m.category_name === "原材料")} defaultValue={String(raw?.id ?? "")} /></Field><Field label="计划原料数量"><input name="planned_raw_qty" type="number" min="0.001" step="0.001" defaultValue="100" required /></Field><Field label="计划原料单位"><Select name="planned_raw_unit_id" items={units} defaultValue={String(unitFor(raw)?.id ?? "")} /></Field><CommonDate /><Field label="备注"><input name="remark" /></Field></>}
      {selected === "batch" && <><Field label="生产任务"><select name="task_id" value={String(selectedBatchTask?.id ?? "")} onChange={(event) => setSelectedBatchTaskId(event.target.value)} required>{activeTasks.map((task) => <option key={String(task.id)} value={String(task.id)}>{String(task.task_no)}</option>)}</select></Field>{selectedBatchTask && <div className="readonlyInfo"><span>产品：{selectedBatchTask.product_name ?? "-"}</span><span>计划生产：{qty(selectedBatchTask.plan_qty)} {selectedBatchTask.unit ?? ""}</span><span>已生产：{qty(selectedBatchTask.produced_qty)} {selectedBatchTask.unit ?? ""}</span><span>待生产：{qty(selectedBatchTask.remaining_production_qty)} {selectedBatchTask.unit ?? ""}</span><span>计划原料：{selectedBatchTask.planned_input_summary || "-"}</span></div>}<Field label="投入物料"><select name="input_material_id" value={String(selectedInputMaterial?.id ?? "")} onChange={(event) => setSelectedInputMaterialId(event.target.value)} required>{materials.filter((m: Row) => m.category_name === "原材料").map((m: Row) => <option key={String(m.id)} value={String(m.id)}>{String(m.name)}</option>)}</select></Field><div className="readonlyInfo"><span>原材料库存：{qty(inputStockQty)} {inputStockUnit}</span></div><Field label="投入数量"><input name="input_qty" type="number" min="0.001" step="0.001" defaultValue="100" required /></Field><Field label="投入单位"><Select name="input_unit_id" items={units} defaultValue={String(unitFor(selectedInputMaterial)?.id ?? "")} /></Field><Field label="产出物料"><Select name="output_material_id" items={materials.filter((m: Row) => m.category_name !== "原材料")} defaultValue={String(selectedBatchTask?.product_id ?? product?.id ?? "")} /></Field><Field label="产出数量"><input key={`batch-output:${selectedBatchTask?.id ?? "none"}`} name="output_qty" type="number" min="0.001" step="0.001" defaultValue={String(selectedBatchTask?.remaining_production_qty || 50)} required /></Field><Field label="产出单位"><Select name="output_unit_id" items={units} defaultValue={String(selectedBatchTask?.unit_id ?? unitFor(product)?.id ?? "")} /></Field><CommonDate /><Field label="备注"><input name="loss" /></Field></>}
      {selected === "delivery" && <><OrderPicker name="sales_order_id" label="销售订单" orders={deliverableSales} onChange={setSelectedDeliverySaleId} />{selectedDeliverySale && <div className="readonlyInfo"><span>客户：{selectedDeliverySale.customer_name ?? "-"}</span><span>产品：{selectedDeliverySale.material_name ?? "-"}</span><span>应交付：{qty(selectedDeliverySale.order_qty)} {selectedDeliverySale.unit ?? ""}</span><span>已交付：{qty(selectedDeliverySale.delivered_qty)} {selectedDeliverySale.unit ?? ""}</span><span>未交付：{qty(selectedDeliverySale.undelivered_qty)} {selectedDeliverySale.unit ?? ""}</span></div>}<input type="hidden" name="material_id" value={String(deliveryMaterial?.id ?? "")} /><div className="batchRows"><div className="batchRowsHead"><span>成品批次</span><button type="button" className="tableIcon batchAdd" title="添加成品批次" onClick={addDeliveryBatchRow}><Plus size={16} /></button></div>{deliveryBatchRows.map((rowKey, index) => <FinishedBatchPicker key={rowKey} name="batch" label={`批次 ${index + 1}`} batches={deliveryBatches} canRemove={deliveryBatchRows.length > 1} onRemove={() => removeDeliveryBatchRow(rowKey)} />)}</div><Field label="发货数量"><input key={`delivery-qty:${selectedDeliverySale?.id ?? "none"}`} name="qty" type="number" min="0.001" step="0.001" defaultValue={String(selectedDeliverySale?.undelivered_qty ?? 50)} required /></Field><Field label="单位"><Select name="unit_id" items={units} defaultValue={String(selectedDeliverySale?.unit_id ?? unitFor(deliveryMaterial)?.id ?? "")} /></Field><CommonDate /></>}
      {selected === "receipt" && <><OrderPicker name="sales_order_id" label="销售订单" orders={receivableSales} onChange={setSelectedReceiptSaleId} /><div className="readonlyInfo"><span>应收：{money(selectedReceiptSale?.total_amount)} 元</span><span>已收：{money(selectedReceiptSale?.received_amount)} 元</span><span>未收：{money(selectedReceiptSale?.unreceived_amount)} 元</span></div><Field label="收款金额"><input key={`receipt-amount:${selectedReceiptSale?.id ?? "none"}`} name="amount" type="number" min="0.01" step="0.01" defaultValue={String(selectedReceiptSale?.unreceived_amount ?? "")} required /></Field><CommonDate /><Field label="收款方式"><select name="method"><option>转账</option><option>现金</option><option>其他</option></select></Field><Field label="参考号"><input name="reference" /></Field><Field label="备注"><input name="remark" /></Field></>}
    </div><div className="formFooter"><button type="submit"><Plus size={17} />提交</button></div></form>}
  </section>;
}

function AiAssistant() {
  const [text, setText] = useState("");
  const [messages, setMessages] = useState<Row[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<Row>({ provider: "自定义兼容接口", base_url: "", api_key: "", model: "" });
  const [notice, setNotice] = useState("");
  const [settingsNotice, setSettingsNotice] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingNetwork, setTestingNetwork] = useState(false);
  const contextLimit = 80;
  async function loadAi() {
    try {
      const [savedMessages, savedSettings] = await Promise.all([api("/ai/messages"), api("/ai/settings")]);
      setMessages(savedMessages.length ? savedMessages : [{ role: "assistant", content: "你好，我可以帮你查询库存、订单、生产和数据一致性。" }]);
      setSettings((current) => ({ ...current, ...savedSettings }));
    } catch (error) { setNotice((error as Error).message); }
  }
  useEffect(() => { loadAi(); }, []);
  async function ask() {
    const message = text.trim();
    if (!message) return;
    setText("");
    try {
      const result = await api("/ai/query", { method: "POST", body: JSON.stringify({ message }) });
      setMessages((items) => [...items, { role: "user", content: message }, { role: "assistant", content: result.answer }]);
      if (Number(result.context_count) >= 64) setNotice("对话上下文即将达到上限，建议重置后继续新的主题。");
    } catch (error) { setNotice((error as Error).message); setText(message); }
  }
  async function saveSettings(event: FormEvent) {
    event.preventDefault();
    setSavingSettings(true);
    setSettingsNotice("正在保存 AI 接口设置...");
    try {
      await api("/ai/settings", { method: "PUT", body: JSON.stringify(settings) });
      setSettingsNotice("AI 接口设置已保存到当前账户。");
      setNotice("");
    } catch (error) {
      setSettingsNotice((error as Error).message);
    } finally {
      setSavingSettings(false);
    }
  }
  async function testNetwork() {
    setTestingNetwork(true);
    setSettingsNotice("正在测试接口连通性...");
    try {
      const result = await api("/ai/test-network", { method: "POST" });
      setSettingsNotice(result.message);
      setNotice("");
    } catch (error) {
      setSettingsNotice((error as Error).message);
    } finally {
      setTestingNetwork(false);
    }
  }
  async function resetMessages() {
    if (!window.confirm("确认重置当前账户的全部对话记录？")) return;
    await api("/ai/messages", { method: "DELETE" });
    setMessages([{ role: "assistant", content: "对话已重置。请告诉我需要查询的业务。" }]); setNotice("对话上下文已重置。");
  }
  const progress = Math.min(100, Math.round(messages.length / contextLimit * 100));
  const provider = String(settings.provider);
  const preset = Boolean(aiProviderDefaults[provider]);
  return <><section className="chat"><div className="chatHead"><MessageCircle size={20} /><div><h2>智能对话</h2><span>对话记录与接口配置仅保存于当前账户</span></div><div className="chatActions"><button className="iconBtn" title="重置对话" onClick={resetMessages}><RotateCcw size={17} /></button><button className="iconBtn" title="AI 接口设置" onClick={() => setSettingsOpen(!settingsOpen)}><Settings2 size={17} /></button></div></div><div className="context"><span>上下文容量 {messages.length} / {contextLimit}</span><i><b style={{ width: `${progress}%` }} /></i></div>{notice && <div className="formMessage">{notice}</div>}<div className="messages">{messages.map((message, index) => <div key={index} className={`bubble ${message.role}`}><span>{message.content}</span></div>)}</div><div className="chatInput"><textarea value={text} onChange={(event) => setText(event.target.value)} placeholder="例如：查询本月待交付销售订单" /><button title="发送" onClick={ask}><MessageCircle size={18} /></button></div></section>{settingsOpen && <form className="entryForm aiSettings" onSubmit={saveSettings}><div className="formHeader"><h2>AI 接口设置</h2><button className="plain" type="button" onClick={() => setSettingsOpen(false)}>关闭</button></div><div className="formGrid"><Field label="服务商"><select value={provider} onChange={(event) => { const selected = event.target.value; setSettingsNotice(""); setSettings((item) => ({ ...item, provider: selected, ...(aiProviderDefaults[selected] ?? {}) })); }}><option>自定义兼容接口</option><option>DeepSeek</option><option>通义千问</option><option>智谱</option><option>月之暗面</option><option>火山引擎</option></select></Field><Field label="接口地址"><input value={String(settings.base_url)} readOnly={preset} onChange={(event) => { setSettingsNotice(""); setSettings((item) => ({ ...item, base_url: event.target.value })); }} placeholder="选择服务商后自动填写" required /></Field><Field label="模型名称"><input value={String(settings.model)} readOnly={preset} onChange={(event) => { setSettingsNotice(""); setSettings((item) => ({ ...item, model: event.target.value })); }} placeholder="选择服务商后自动填写" required /></Field><Field label="API 密钥"><input type="password" value={String(settings.api_key)} onChange={(event) => { setSettingsNotice(""); setSettings((item) => ({ ...item, api_key: event.target.value })); }} placeholder={settings.has_api_key ? "已保存，留空则不修改" : "只需填入 API 密钥"} /></Field></div>{settingsNotice && <div className="formMessage settingsFeedback" role="status">{settingsNotice}</div>}<div className="formFooter"><button type="button" className="plain testNetwork" onClick={testNetwork} disabled={testingNetwork || savingSettings}><Wifi size={17} />{testingNetwork ? "正在测试..." : "测试联网"}</button><button type="submit" disabled={savingSettings || testingNetwork}><Settings2 size={17} />{savingSettings ? "正在保存..." : "保存设置"}</button></div></form>}</>;
}

function App() {
  const [logged, setLogged] = useState(false);
  const [active, setActive] = useState("dashboard");
  const [subview, setSubview] = useState("概览");
  const [expandedModule, setExpandedModule] = useState<string | null>(null);
  const [data, setData] = useState<Record<string, any>>({});
  const [error, setError] = useState("");
  async function load() {
    setError("");
    try {
      const [boot, dashboard, inventory, ledger, purchases, goods, payments, sales, tasks, batches, deliveries, receipts] = await Promise.all([
        api("/bootstrap"), api("/dashboard"), api("/inventory"), api("/inventory-ledger"), api("/purchase-orders"), api("/goods-receipts"), api("/purchase-payments"), api("/sales-orders"), api("/production-tasks"), api("/production-batches"), api("/delivery-orders"), api("/sales-receipts")
      ]);
      setData({ boot, dashboard, inventory, ledger, purchases, goods, payments, sales, tasks, batches, deliveries, receipts });
      setLogged(true);
    } catch (err) {
      setError((err as Error).message);
      if ((err as Error).message.includes("登录")) setLogged(false);
    }
  }
  useEffect(() => { api("/auth/me").then(() => load()).catch(() => setLogged(false)); }, []);
  if (!logged) return <Login onDone={load} />;
  const cards = data.dashboard ?? {};
  const subviews: Record<string, string[]> = { master: ["物料类型", "单位", "物料档案", "供应商", "客户"], purchase: ["采购订单", "到货入库", "采购付款"], production: ["生产计划", "生产批次"], sales: ["销售订单", "销售交付", "销售收款"], inventory: ["原材料库存", "成品库存", "库存台账"] };
  const currentSubviews = subviews[active] ?? [];
  const previewRows = subview === "物料类型" ? (data.boot?.categories ?? []) : subview === "单位" ? (data.boot?.units ?? []) : subview === "物料档案" ? (data.boot?.materials ?? []) : subview === "供应商" ? (data.boot?.partners ?? []).filter((row: Row) => row.type === "supplier") : subview === "客户" ? (data.boot?.partners ?? []).filter((row: Row) => row.type === "customer") : subview === "采购订单" ? (data.purchases ?? []) : subview === "到货入库" ? (data.goods ?? []) : subview === "采购付款" ? (data.payments ?? []) : subview === "生产计划" ? (data.tasks ?? []) : subview === "生产批次" ? (data.batches ?? []) : subview === "销售订单" ? (data.sales ?? []) : subview === "销售交付" ? (data.deliveries ?? []) : subview === "销售收款" ? (data.receipts ?? []) : subview === "原材料库存" ? (data.inventory ?? []).filter((row: Row) => row.category_name === "原材料") : subview === "成品库存" ? (data.inventory ?? []).filter((row: Row) => row.category_name !== "原材料") : (data.ledger ?? []);
  const filteredRows = previewRows;
  const tableTitle = (title: string) => title;
  const tableFor = () => {
    if (active === "master" && subview === "物料类型") return <CategoryManager rows={filteredRows} refresh={load} />;
    if (active === "master" && subview === "单位") return <><StatusManagedTable title={tableTitle("计量单位")} entity="units" rows={filteredRows} refresh={load} fields={["name", "symbol", "unit_group"]} /><UnitConversionTable rows={data.boot?.unitConversions ?? []} refresh={load} /></>;
    if (active === "master" && subview === "物料档案") return <MaterialTable rows={filteredRows} boot={data.boot ?? {}} refresh={load} />;
    if (active === "master" && subview === "供应商") return <StatusManagedTable title={tableTitle("供应商")} entity="partners" rows={filteredRows} refresh={load} fields={["name", "contact", "phone", "address", "category_note", "enabled", "remark"]} />;
    if (active === "master") return <StatusManagedTable title={tableTitle("客户")} entity="partners" rows={filteredRows} refresh={load} fields={["name", "contact", "phone", "address", "category_note", "enabled", "remark"]} />;
    if (active === "purchase" && subview === "采购订单") return <PurchaseOrderTable rows={filteredRows} partners={data.boot?.partners ?? []} boot={data.boot ?? {}} refresh={load} />;
    if (active === "purchase" && subview === "到货入库") return <GoodsReceiptTable rows={filteredRows} boot={data.boot ?? {}} refresh={load} />;
    if (active === "purchase") return <PurchasePaymentTable rows={filteredRows} refresh={load} />;
    if (active === "production" && subview === "生产计划") return <ProductionTaskTable rows={filteredRows} boot={data.boot ?? {}} sales={data.sales ?? []} refresh={load} />;
    if (active === "production") return <ProductionBatchTable rows={filteredRows} boot={data.boot ?? {}} tasks={data.tasks ?? []} refresh={load} />;
    if (active === "sales" && subview === "销售订单") return <SalesOrderTable rows={filteredRows} partners={data.boot?.partners ?? []} boot={data.boot ?? {}} refresh={load} />;
    if (active === "sales" && subview === "销售交付") return <DeliveryOrderTable rows={filteredRows} boot={data.boot ?? {}} refresh={load} />;
    if (active === "sales") return <SalesReceiptTable rows={filteredRows} refresh={load} />;
    if (active === "inventory" && subview === "原材料库存") return <InventorySummaryTable title="原材料库存" rows={filteredRows} onLedger={() => setSubview("库存台账")} />;
    if (active === "inventory" && subview === "成品库存") return <InventorySummaryTable title="成品库存" rows={filteredRows} onLedger={() => setSubview("库存台账")} />;
    return <InventoryLedgerTable rows={filteredRows} refresh={load} />;
  };
  const goTo = (module: string, view: string) => { setActive(module); setSubview(view); setExpandedModule(module); };
  return (
    <div className="app">
      <aside>
        <div className="brand">富渔达</div>
        {modules.map((item) => {
          const Icon = item.icon;
          const children = subviews[item.key] ?? [];
          const expanded = expandedModule === item.key && children.length > 0;
          return <div className="navGroup" key={item.key}><button className={active === item.key ? "nav active" : "nav"} aria-expanded={expanded} onClick={() => { if (children.length) { setExpandedModule(expanded ? null : item.key); } setActive(item.key); setSubview(children[0] ?? "概览"); }}><Icon size={18} />{item.label}{children.length > 0 && <ChevronDown className={expanded ? "chevron open" : "chevron"} size={15} />}</button>{expanded && <div className="navChildren">{children.map((child) => <button className={subview === child ? "active" : ""} key={child} onClick={() => { setActive(item.key); setSubview(child); }}>{child}</button>)}</div>}</div>;
        })}
        <button className="nav" onClick={() => api("/auth/logout", { method: "POST" }).then(() => setLogged(false))}><LogOut size={18} />退出</button>
      </aside>
      <main>
        <header><h1>{modules.find((m) => m.key === active)?.label}</h1><button className="iconBtn" onClick={load} title="刷新当前数据"><RefreshCw size={17} /></button></header>
        {error && <div className="error">{error}</div>}
        {active === "dashboard" && <DashboardScreen cards={cards} onGo={goTo} />}
        {currentSubviews.length > 0 && <React.Fragment key={`workspace:${active}:${subview}`}><CreatePanel active={active} subview={subview} boot={data.boot ?? {}} purchases={data.purchases ?? []} sales={data.sales ?? []} tasks={data.tasks ?? []} inventory={data.inventory ?? []} refresh={load} />{tableFor()}{active !== "master" && !(active === "inventory" && subview !== "库存台账") && <DataPreview title={subview} rows={previewRows} amountKey={active === "inventory" ? "base_qty" : "total_amount"} />}</React.Fragment>}
        {active === "ai" && <AiAssistant />}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
