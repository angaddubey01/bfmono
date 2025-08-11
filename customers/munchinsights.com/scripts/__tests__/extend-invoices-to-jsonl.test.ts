#! /usr/bin/env -S bff test

import { assertEquals } from "@std/assert";

import { runExtendInvoiceExtraction } from "../extend-invoices-to-jsonl.ts";

Deno.test("writes JSONL data for invoices while handling failures", async () => {
  const controller = new AbortController();
  const invoicesFirst = [
    { id: "1" },
    { id: "2" },
  ];
  const invoicesSecond = [{ id: "3" }];

  const server = Deno.serve({ port: 0, signal: controller.signal }, (req) => {
    const { pathname, searchParams } = new URL(req.url);
    if (pathname === "/invoices") {
      const cursor = searchParams.get("cursor");
      if (cursor === null) {
        return Response.json({ invoices: invoicesFirst, nextCursor: "b" });
      }
      if (cursor === "b") {
        return Response.json({ invoices: invoicesSecond, nextCursor: null });
      }
    }
    if (pathname.startsWith("/invoices/") && pathname.endsWith("/spatial-text")) {
      const id = pathname.split("/")[2];
      if (id === "2") {
        return new Response("", { status: 500 });
      }
      return Response.json({ text: `text-${id}` });
    }
    return new Response("Not Found", { status: 404 });
  });

  const baseUrl = `http://localhost:${(server.addr as Deno.NetAddr).port}`;
  Deno.env.set("EXTEND_API_BASE_URL", baseUrl);
  Deno.env.set("EXTEND_API_KEY", "test");

  const output = await Deno.makeTempFile();

  try {
    await runExtendInvoiceExtraction({ outputPath: output });
    const content = await Deno.readTextFile(output);
    const lines = content.trim().split("\n").map((l) => JSON.parse(l));
    assertEquals(lines, [
      { invoiceId: "1", spatialText: "text-1" },
      { invoiceId: "3", spatialText: "text-3" },
    ]);
  } finally {
    controller.abort();
    await server.finished;
    await Deno.remove(output);
  }
});
