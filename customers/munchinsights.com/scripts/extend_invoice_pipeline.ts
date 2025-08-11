import { parseArgs } from "@std/cli/parse-args";
import { getConfigurationVariable } from "../../../packages/get-configuration-var/get-configuration-var.ts";
import { getLogger } from "../../../packages/logger/logger.ts";
import { dirname } from "@std/path/dirname";

const logger = getLogger(import.meta);

interface ExtendInvoice {
  id: string;
}

interface ListInvoicesResponse {
  invoices?: Array<ExtendInvoice>;
  results?: Array<ExtendInvoice>;
  next_page?: string | null;
  pagination?: { next?: string | null };
}

const args = parseArgs(Deno.args, {
  string: ["output"],
  default: {
    output:
      "customers/munchinsights.com/data/extend-invoices.jsonl",
  },
});

const EXTEND_API_BASE_URL =
  getConfigurationVariable("EXTEND_API_BASE_URL") ??
  "https://api.extend.com";
const EXTEND_API_KEY = getConfigurationVariable("EXTEND_API_KEY");
const EXTEND_CUSTOMER_ID = getConfigurationVariable("EXTEND_CUSTOMER_ID");

if (!EXTEND_API_KEY) {
  logger.error("EXTEND_API_KEY is required");
  Deno.exit(1);
}

async function listInvoices(): Promise<Array<ExtendInvoice>> {
  const invoices: Array<ExtendInvoice> = [];
  let page = 1;
  while (true) {
    const url =
      `${EXTEND_API_BASE_URL}/invoices?` +
      (EXTEND_CUSTOMER_ID ? `customer_id=${EXTEND_CUSTOMER_ID}&` : "") +
      `page=${page}`;
    try {
      const res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${EXTEND_API_KEY}`,
          "Content-Type": "application/json",
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data: ListInvoicesResponse = await res.json();
      const pageInvoices: Array<ExtendInvoice> =
        data.invoices ?? data.results ?? [];
      invoices.push(...pageInvoices);
      const hasNext =
        data.next_page !== undefined && data.next_page !== null ? true :
          data.pagination?.next !== undefined && data.pagination.next !== null;
      if (hasNext) {
        page += 1;
        continue;
      }
      break;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error(`Failed to fetch invoices page ${page}: ${message}`);
      break;
    }
  }
  return invoices;
}

async function fetchSpatialText(invoiceId: string): Promise<unknown> {
  const url =
    `${EXTEND_API_BASE_URL}/invoices/${invoiceId}/spatial-text`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${EXTEND_API_KEY}`,
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return await res.json();
  }
  return await res.text();
}

async function main(): Promise<void> {
  const invoices = await listInvoices();
  const total = invoices.length;
  logger.info(`Fetched ${total} invoices`);

  const outputPath = args.output as string;
  await Deno.mkdir(dirname(outputPath), { recursive: true }).catch(() => {});

  const file = await Deno.open(outputPath, {
    create: true,
    write: true,
    truncate: true,
  });
  const enc = new TextEncoder();
  let processed = 0;
  let failures = 0;

  for (const invoice of invoices) {
    processed += 1;
    logger.info(`Processing ${processed}/${total}: ${invoice.id}`);
    try {
      const spatial = await fetchSpatialText(invoice.id);
      const record = {
        invoice_id: invoice.id,
        spatial_text: spatial,
      };
      const line = `${JSON.stringify(record)}\n`;
      await file.write(enc.encode(line));
    } catch (error) {
      failures += 1;
      const message = error instanceof Error ? error.message : String(error);
      logger.error(
        `Failed processing invoice ${invoice.id}: ${message}`,
      );
    }
  }

  file.close();
  logger.info(
    `Complete. Success: ${processed - failures}, Failed: ${failures}. JSONL saved to ${outputPath}`,
  );
}

if (import.meta.main) {
  await main();
}
