export type TableRow = Record<string, string | number | undefined | null>;

function formatNumber(value: number): string {
  return parseFloat(value.toFixed(3)).toString();
}

function computeColumns(rows: TableRow[]): string[] {
  const cols = new Set<string>();
  for (const row of rows) {
    Object.keys(row).forEach((k) => cols.add(k));
  }
  return Array.from(cols);
}

function normalizeRows(rows: TableRow[], columns: string[]): string[][] {
  return rows.map((row) =>
    columns.map((col) => {
      const val = row[col];
      if (typeof val === "number") {
        return formatNumber(val);
      }
      if (val === undefined || val === null) return "";
      return String(val);
    })
  );
}

export function printTable(
  title: string,
  rows: TableRow[],
): void {
  if (rows.length === 0) {
    return;
  }
  const columns = computeColumns(rows);
  const normalized = normalizeRows(rows, columns);
  const widths = columns.map((c, i) =>
    Math.max(
      c.length,
      ...normalized.map((row) => row[i].length),
    )
  );
  if (title) {
    console.log(`\n${title}`);
  } else {
    console.log("");
  }
  const header = columns
    .map((c, i) => c.padEnd(widths[i]))
    .join("  ");
  console.log(header);
  console.log(widths.map((w) => "-".repeat(w)).join("  "));
  for (const row of normalized) {
    const line = row.map((cell, i) => cell.padEnd(widths[i])).join("  ");
    console.log(line);
  }
}

export function printKeyValueTable(
  title: string,
  obj: Record<string, string | number>,
): void {
  const rows = Object.entries(obj).map(([key, value]) => ({
    Key: key,
    Value: typeof value === "number" ? value : value,
  }));
  printTable(title, rows);
}

