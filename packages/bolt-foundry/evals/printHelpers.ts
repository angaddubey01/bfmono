// deno-lint-ignore-file no-console
export type TableRecord = Record<string, unknown>;

export function formatNumber(value: number): string {
  const fixed = value.toFixed(3);
  return fixed.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}

function formatValue(value: unknown): string {
  if (typeof value === "number") return formatNumber(value);
  return String(value == null ? "" : value);
}

function buildLines(headers: string[], rows: string[][]): string[] {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => r[i].length))
  );

  const divider = `+${widths.map((w) => "-".repeat(w + 2)).join("+")}+`;
  const formatRow = (cells: string[]) =>
    `|${cells.map((c, i) => ` ${c.padEnd(widths[i])} `).join("|")}|`;

  const lines: string[] = [];
  lines.push(divider);
  lines.push(formatRow(headers));
  lines.push(divider);
  for (const row of rows) lines.push(formatRow(row));
  lines.push(divider);
  return lines;
}

export function printTable(records: TableRecord[], title?: string): void {
  if (records.length === 0) return;
  const headers = Object.keys(records[0]);
  const rows = records.map((r) => headers.map((h) => formatValue(r[h])));
  const lines = buildLines(headers, rows);
  if (title) console.log(`\n${title}`);
  lines.forEach((l) => console.log(l));
}

export function printObjectTable(
  obj: Record<string, unknown>,
  title?: string,
  keyHeader = "Key",
  valueHeader = "Value",
): void {
  const records = Object.entries(obj).map(([k, v]) => ({
    [keyHeader]: k,
    [valueHeader]: formatValue(v),
  }));
  printTable(records, title);
}
