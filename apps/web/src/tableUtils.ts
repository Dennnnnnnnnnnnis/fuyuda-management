export type TableRow = Record<string, unknown>;

export type TableSort = { key: string; asc: boolean } | null;

const rowKeyFields = [
  "id",
  "order_no",
  "receipt_no",
  "payment_no",
  "task_no",
  "batch_no",
  "delivery_no",
  "flow_no",
  "code",
  "name"
];

export function tableRowKey(row: TableRow, fallbackIndex: number) {
  for (const field of rowKeyFields) {
    const value = row[field];
    if (value !== undefined && value !== null && String(value) !== "") return `${field}:${String(value)}`;
  }
  return `row:${fallbackIndex}`;
}

function isDateLikeKey(key: string) {
  return key.includes("date") || key.endsWith("_at");
}

function compareValue(left: unknown, right: unknown, key: string) {
  if (isDateLikeKey(key)) {
    const leftDate = new Date(String(left ?? "")).getTime();
    const rightDate = new Date(String(right ?? "")).getTime();
    if (Number.isFinite(leftDate) && Number.isFinite(rightDate)) return leftDate - rightDate;
  }
  const leftNumber = Number(left);
  const rightNumber = Number(right);
  if (left !== "" && right !== "" && Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) return leftNumber - rightNumber;
  return String(left ?? "").localeCompare(String(right ?? ""), "zh-CN", { numeric: true });
}

export function sortRowsForTable<T extends TableRow>(rows: T[], sort: TableSort) {
  if (!sort) return [...rows];
  return rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) => {
      const compared = compareValue(left.row[sort.key], right.row[sort.key], sort.key);
      if (compared === 0) return left.index - right.index;
      return sort.asc ? compared : -compared;
    })
    .map((item) => item.row);
}
