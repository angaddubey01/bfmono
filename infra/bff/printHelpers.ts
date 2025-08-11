#! /usr/bin/env -S bff

import { getLogger } from "packages/logger/logger.ts";

const logger = getLogger(import.meta);

export function formatNumber(value: number, dp = 3): string {
  if (!Number.isFinite(value)) return String(value);
  const fixed = value.toFixed(dp);
  return fixed.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}

export function printConfigTable(config: {
  inputFile: string;
  deckFile: string;
  model: string;
}) {
  // deno-lint-ignore no-console
  console.log("\nEval configuration:");
  // deno-lint-ignore no-console
  console.table({
    "Input": config.inputFile,
    "Deck": config.deckFile,
    "Model": config.model,
  });
}

export function printResultsTable(results: Array<{
  id?: string;
  score: number;
  latencyInMs: number;
  output?: { notes?: string };
}>) {
  // deno-lint-ignore no-console
  console.log("\nEvaluation Results:");
  // deno-lint-ignore no-console
  console.table(
    results.map((r) => ({
      "Sample": r.id ?? "",
      "Score": r.score,
      "Latency (ms)": formatNumber(r.latencyInMs, 0),
      "Notes": r.output?.notes ?? "",
    })),
  );
}

export function printSummaryTable(summary: {
  averageScore: number;
  averageLatencyMs: number;
  totalSamples: number;
}) {
  // deno-lint-ignore no-console
  console.log("\nSummary:");
  // deno-lint-ignore no-console
  console.table({
    "Average Score": formatNumber(summary.averageScore),
    "Average Latency (ms)": formatNumber(summary.averageLatencyMs, 0),
    "Total Samples": summary.totalSamples,
  });
}

export function printCalibrationTable(metrics: {
  exactMatches: number;
  withinOne: number;
  total: number;
  averageAbsoluteError: number;
}) {
  const exactPct = (metrics.exactMatches / metrics.total) * 100;
  const withinOnePct = (metrics.withinOne / metrics.total) * 100;
  // deno-lint-ignore no-console
  console.log("\nJudge Calibration:");
  // deno-lint-ignore no-console
  console.table({
    "Exact Match Rate": `${formatNumber(exactPct, 1)}% (${metrics.exactMatches}/${metrics.total})`,
    "Within ±1 Accuracy": `${formatNumber(withinOnePct, 1)}% (${metrics.withinOne}/${metrics.total})`,
    "Average Absolute Error": formatNumber(metrics.averageAbsoluteError, 3),
    "Samples with Ground Truth": metrics.total,
  });
}

export function printDisagreements(disagreements: Array<{
  id?: string;
  judge: number;
  truth: number;
}>, limit = 10) {
  if (disagreements.length === 0) return;
  const sorted = disagreements
    .map((d) => ({
      id: d.id ?? "",
      judge: d.judge,
      truth: d.truth,
      delta: d.judge - d.truth,
      absDelta: Math.abs(d.judge - d.truth),
    }))
    .sort((a, b) => b.absDelta - a.absDelta);

  const rows = sorted.slice(0, limit).map((d) => ({
    "Sample": d.id,
    "Judge": d.judge,
    "Truth": d.truth,
    "Δ": d.delta > 0 ? `+${d.delta}` : `${d.delta}`,
  }));

  // deno-lint-ignore no-console
  console.log("\nDisagreements:");
  // deno-lint-ignore no-console
  console.table(rows);
  if (sorted.length > limit) {
    logger.debug(`Hidden ${sorted.length - limit} additional disagreements`);
  }
}

