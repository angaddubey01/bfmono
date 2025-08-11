Munchinsights End-to-End Extend Export

This repository includes an end-to-end script that pulls invoices from the Extend API, retrieves their spatial text, and converts the results to JSONL training data usable by Bolt Foundry Evals and graders.

Script

- Path: customers/munchinsights.com/scripts/extend_export.ts
- Runtime: Deno 2.x

Configuration

Provide configuration via environment variables (preferred using @bolt-foundry/get-configuration-var) or CLI flags:

- EXTEND_API_TOKEN (required) – API token for Extend
- EXTEND_API_BASE_URL (optional) – defaults to https://api.extend.com
- EXTEND_CUSTOMER_ID (optional) – filter invoices by customer
- EXTEND_SPATIAL_PATH (optional) – override spatial-text endpoint path, use :id for invoice id
- EXTEND_EXPORT_OUT_DIR (optional) – output directory (defaults to customers/munchinsights.com/data)

Usage

deno run -A customers/munchinsights.com/scripts/extend_export.ts \
  --outFile extend_spatial_train.jsonl \
  --limit 250 \
  --status paid \
  --startDate 2025-01-01 \
  --endDate 2025-07-01

CLI flags:

- --token – Provide token via CLI instead of env
- --baseUrl – Override base URL
- --customerId – Filter by customer
- --status – Filter by invoice status if supported by your Extend account
- --startDate / --endDate – ISO dates to filter
- --limit – Max number of invoices to export
- --outDir – Output directory
- --outFile – Output filename

Output

The exporter writes three files:

1) JSONL samples – <outDir>/<outFile>
   Each line is a record with messages[0] containing the prompt and spatial text, and metadata with invoice details.

2) Errors log – <outDir>/<outFile>.errors.log
   JSON lines of any invoices that failed to export.

3) Status – <outDir>/<outFile>.status.json
   Summary with counts, duration, filters used, and paths.

Progress & Resilience

- Uses a terminal spinner and periodic progress updates
- Retries transient errors with exponential backoff
- Continues past per-invoice failures and logs them

Notes

- The exporter attempts common spatial-text endpoints and allows an override. Adjust EXTEND_SPATIAL_PATH if your Extend account uses a different route.
- The JSONL structure is compatible with Bolt Foundry Evals (messages array). Add assistant outputs later when labels are available to create fully supervised samples.

