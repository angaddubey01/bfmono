#! /usr/bin/env -S deno run -A

import { getConfigurationVariable } from "@bolt-foundry/get-configuration-var";

interface InvoiceSummary {
  id: string;
}

interface InvoicePage {
  invoices: Array<InvoiceSummary>;
  nextCursor: string | null;
}

async function fetchInvoiceList(baseUrl: string, apiKey: string) {
  const result: Array<InvoiceSummary> = [];
  let cursor: string | null = null;
  while (true) {
    const url = new URL("/invoices", baseUrl);
    if (cursor) url.searchParams.set("cursor", cursor);
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) {
      throw new Error(`Invoice list request failed: ${res.status}`);
    }
    const data = (await res.json()) as InvoicePage;
    result.push(...(data.invoices ?? []));
    cursor = data.nextCursor;
    if (!cursor) break;
  }
  return result;
}

async function fetchSpatialText(baseUrl: string, apiKey: string, id: string) {
  const url = `${baseUrl}/invoices/${id}/spatial-text`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) {
    throw new Error(`Spatial text request failed: ${res.status}`);
  }
  const data = await res.json() as
    | { text: string }
    | { pages: Array<{ text: string }> };
  if ("text" in data) return data.text;
  if ("pages" in data) return data.pages.map((p) => p.text).join("\n");
  throw new Error("Invalid spatial text response");
}

export interface RunOptions {
  outputPath: string;
}

export async function runExtendInvoiceExtraction(options: RunOptions) {
  const baseUrl = getConfigurationVariable("EXTEND_API_BASE_URL");
  const apiKey = getConfigurationVariable("EXTEND_API_KEY");
  if (!baseUrl) throw new Error("Missing EXTEND_API_BASE_URL");
  if (!apiKey) throw new Error("Missing EXTEND_API_KEY");
  const invoices = await fetchInvoiceList(baseUrl, apiKey);
  console.log(`Processing ${invoices.length} invoices`);
  const file = await Deno.open(options.outputPath, {
    write: true,
    create: true,
    truncate: true,
  });
  const encoder = new TextEncoder();
  let success = 0;
  try {
    for (let i = 0; i < invoices.length; i++) {
      const inv = invoices[i];
      try {
        const spatial = await fetchSpatialText(baseUrl, apiKey, inv.id);
        const line = { invoiceId: inv.id, spatialText: spatial };
        await file.write(encoder.encode(JSON.stringify(line) + "\n"));
        success++;
        console.log(`Processed ${i + 1}/${invoices.length}`);
      } catch (err) {
        console.error(`Invoice ${inv.id} failed`, err);
      }
    }
    console.log(
      `Completed ${invoices.length} invoices (${success} succeeded, ${invoices.length - success} failed)`,
    );
  } finally {
    file.close();
  }
}

if (import.meta.main) {
  const outputPath = Deno.args[0] ?? "extend-invoices.jsonl";
  await runExtendInvoiceExtraction({ outputPath });
}

