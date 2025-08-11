// deno-lint-ignore-file no-console
import { getConfigurationVariable } from "@bolt-foundry/get-configuration-var";
import { getLogger, startSpinner } from "@bolt-foundry/logger";
import { join } from "@std/path/join";
import { ensureDir } from "@std/fs/ensure-dir";

type JsonlMessage = { role: string; content: string };
type JsonlRecord = {
  messages: Array<JsonlMessage>;
  id?: string;
  score?: number;
  metadata?: Record<string, unknown>;
};

type ExtendInvoice = {
  id: string;
  vendor_name?: string;
  invoice_number?: string;
  invoice_date?: string;
  total_amount?: number;
};

type ListResponse<T> = {
  data: Array<T>;
  next_cursor?: string | null;
  total?: number;
};

const log = getLogger(import.meta);

function parseArgs(args: Array<string>) {
  const out: Record<string, string | boolean | number> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = args[i + 1];
      if (!next || next.startsWith("--")) {
        out[key] = true;
      } else {
        out[key] = next;
        i++;
      }
    }
  }
  return out;
}

function env(name: string, fallback?: string): string | undefined {
  const v = getConfigurationVariable(name);
  return v ?? fallback;
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  opts: { retries?: number; retryDelayMs?: number; retryOn?: Array<number> } = {},
): Promise<Response> {
  const retries = opts.retries ?? 3;
  const retryDelayMs = opts.retryDelayMs ?? 800;
  const retryOn = new Set(opts.retryOn ?? [408, 429, 500, 502, 503, 504]);

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 60_000);
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timeout);
      if (res.ok || !retryOn.has(res.status) || attempt === retries) {
        return res;
      }
      const backoff = retryDelayMs * Math.pow(2, attempt);
      log.warn(`HTTP ${res.status} for ${url} - retrying in ${backoff}ms`);
      await new Promise((r) => setTimeout(r, backoff));
    } catch (err) {
      if (attempt === retries) throw err;
      const backoff = retryDelayMs * Math.pow(2, attempt);
      log.warn(`Network error for ${url}: ${err?.message ?? err} - retrying in ${backoff}ms`);
      await new Promise((r) => setTimeout(r, backoff));
    }
  }
  // Should never reach here
  throw new Error("fetchWithRetry: exhausted retries");
}

function getBaseHeaders(token: string): HeadersInit {
  return {
    Accept: "application/json",
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

function buildUrl(base: string, path: string, params?: Record<string, string | number | boolean | undefined>) {
  const u = new URL(path.startsWith("http") ? path : base.replace(/\/$/, "") + "/" + path.replace(/^\//, ""));
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) {
        u.searchParams.set(k, String(v));
      }
    }
  }
  return u.toString();
}

async function listInvoices(
  baseUrl: string,
  token: string,
  {
    customerId,
    limit,
    status,
    startDate,
    endDate,
  }: {
    customerId?: string;
    limit?: number;
    status?: string;
    startDate?: string;
    endDate?: string;
  },
): Promise<Array<ExtendInvoice>> {
  const invoices: Array<ExtendInvoice> = [];
  let cursor: string | undefined = undefined;
  const pageSize = 100;
  const max = limit ?? Infinity;

  while (invoices.length < max) {
    const url = buildUrl(baseUrl, "/v1/invoices", {
      customer_id: customerId,
      status,
      start_date: startDate,
      end_date: endDate,
      limit: Math.min(pageSize, Math.max(1, max - invoices.length)),
      cursor,
    });
    const res = await fetchWithRetry(url, { headers: getBaseHeaders(token) });
    if (!res.ok) {
      throw new Error(`Failed to list invoices: ${res.status} ${res.statusText}`);
    }
    const body = (await res.json()) as ListResponse<ExtendInvoice> | Array<ExtendInvoice>;
    let page: Array<ExtendInvoice> = [];
    if (Array.isArray(body)) {
      page = body;
      cursor = undefined;
    } else {
      page = body.data ?? [];
      cursor = body.next_cursor ?? undefined;
    }
    if (page.length === 0) break;
    invoices.push(...page);
    if (!cursor) break;
  }
  return invoices.slice(0, limit ?? invoices.length);
}

async function getInvoiceSpatialText(
  baseUrl: string,
  token: string,
  invoiceId: string,
): Promise<string> {
  // Try common endpoints; allow override via EXTEND_SPATIAL_PATH
  const customPath = env("EXTEND_SPATIAL_PATH");
  const tryPaths = customPath
    ? [customPath.replace(":id", invoiceId)]
    : [
      `/v1/invoices/${invoiceId}/spatial-text`,
      `/v1/invoices/${invoiceId}/spatial_text`,
      `/invoices/${invoiceId}/spatial_text`,
    ];

  for (const path of tryPaths) {
    const url = buildUrl(baseUrl, path);
    const res = await fetchWithRetry(url, { headers: getBaseHeaders(token) });
    if (res.ok) {
      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const json = await res.json();
        // Support either {text: string} or {spatial_text: string} or raw
        const text =
          typeof json === "string"
            ? json
            : json.text ?? json.spatial_text ?? JSON.stringify(json);
        return String(text);
      } else {
        const text = await res.text();
        return text;
      }
    }
    // 404 => try next path
    if (res.status !== 404) {
      const body = await res.text();
      throw new Error(`Failed spatial text (${res.status}): ${body}`);
    }
  }
  throw new Error("No spatial text endpoint succeeded");
}

function buildPrompt(spatialText: string, invoice?: ExtendInvoice): string {
  const header = invoice
    ? `Vendor: ${invoice.vendor_name ?? ""} | Invoice #: ${invoice.invoice_number ?? ""} | Date: ${invoice.invoice_date ?? ""}`
    : undefined;
  const lines: Array<string> = [];
  lines.push("Extract structured line items from the following restaurant supplier invoice spatial text.");
  lines.push("Return only strict JSON (no markdown) with fields: line_items[{description, quantity, unit, unit_price, price, pack, pack_unit, pack_size, pack_size_unit}], vendor_name, invoice_number, invoice_date, total_amount.");
  lines.push("If unit is missing, default to CT. Units must be uppercase. Optional pack fields may be null.");
  if (header) lines.push(header);
  lines.push("");
  lines.push("SPATIAL_TEXT_START");
  lines.push(spatialText.trim());
  lines.push("SPATIAL_TEXT_END");
  return lines.join("\n");
}

async function writeJsonlRecord(writer: Deno.FsFile, record: JsonlRecord) {
  const line = JSON.stringify(record);
  await writer.write(new TextEncoder().encode(line + "\n"));
}

async function main() {
  const args = parseArgs(Deno.args);

  const baseUrl = String(args.baseUrl ?? env("EXTEND_API_BASE_URL", "https://api.extend.com"));
  const token = String(args.token ?? env("EXTEND_API_TOKEN") ?? "");
  const customerId = (args.customerId ?? env("EXTEND_CUSTOMER_ID")) as string | undefined;
  const status = args.status as string | undefined;
  const startDate = args.startDate as string | undefined;
  const endDate = args.endDate as string | undefined;
  const limit = args.limit ? Number(args.limit) : undefined;
  const outDir = String(args.outDir ?? env("EXTEND_EXPORT_OUT_DIR", "customers/munchinsights.com/data"));
  const outFile = String(args.outFile ?? "extend_spatial_train.jsonl");

  if (!token) {
    log.error("Missing EXTEND_API_TOKEN. Provide via env or --token");
    Deno.exit(2);
  }

  await ensureDir(outDir);
  const outputPath = join(outDir, outFile);
  const errorPath = outputPath + ".errors.log";
  const statusPath = outputPath + ".status.json";

  const stopSpinner = startSpinner([
    "Connecting to Extend API...",
    "Listing invoices...",
    "Downloading spatial text and writing JSONL...",
  ]);

  const startedAt = new Date();
  const timed = (label: string) => (msg: string) => log.info(`${label}: ${msg}`);
  const info = timed("extend_export");

  try {
    info("Listing invoices");
    const invoices = await listInvoices(baseUrl, token, {
      customerId,
      limit,
      status,
      startDate,
      endDate,
    });
    info(`Found ${invoices.length} invoices`);

    const writer = await Deno.open(outputPath, { write: true, create: true, truncate: true });
    const errWriter = await Deno.open(errorPath, { write: true, create: true, truncate: true });

    let success = 0;
    let failed = 0;
    const total = invoices.length;
    const reportProgress = (i: number) => {
      const pct = total ? Math.floor(((i + 1) / total) * 100) : 0;
      if (Deno.stderr.isTerminal()) {
        const msg = `Progress: ${i + 1}/${total} (${pct}%) - ok:${success} err:${failed}`;
        try {
          Deno.stderr.writeSync(new TextEncoder().encode("\r\x1b[K" + msg));
        } catch (_) {
          // ignore
        }
      } else if ((i + 1) % 10 === 0 || i === total - 1) {
        info(`Processed ${i + 1}/${total} (ok:${success} err:${failed})`);
      }
    };

    for (let i = 0; i < invoices.length; i++) {
      const inv = invoices[i];
      try {
        const spatialText = await getInvoiceSpatialText(baseUrl, token, inv.id);
        const prompt = buildPrompt(spatialText, inv);
        const record: JsonlRecord = {
          id: inv.id,
          messages: [
            { role: "user", content: prompt },
          ],
          metadata: {
            vendor_name: inv.vendor_name,
            invoice_number: inv.invoice_number,
            invoice_date: inv.invoice_date,
            total_amount: inv.total_amount,
            source: "extend",
          },
        };
        await writeJsonlRecord(writer, record);
        success++;
      } catch (err) {
        failed++;
        const line = JSON.stringify({ id: inv.id, error: String(err?.message ?? err) });
        await errWriter.write(new TextEncoder().encode(line + "\n"));
      }
      reportProgress(i);
    }

    writer.close();
    errWriter.close();

    const finishedAt = new Date();
    const statusJson = {
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationSec: Math.round((finishedAt.getTime() - startedAt.getTime()) / 1000),
      outputPath,
      errorPath,
      total,
      success,
      failed,
      filters: { customerId, status, startDate, endDate, limit },
      baseUrl,
    };
    await Deno.writeTextFile(statusPath, JSON.stringify(statusJson, null, 2));

    // Final newline after progress line
    if (Deno.stderr.isTerminal()) console.error("");
    info(`Done. Wrote ${success} samples to ${outputPath}. Failures: ${failed}. Status: ${statusPath}`);
  } catch (err) {
    log.error(`Fatal error: ${err?.message ?? err}`);
    Deno.exit(1);
  } finally {
    stopSpinner();
  }
}

if (import.meta.main) {
  await main();
}

