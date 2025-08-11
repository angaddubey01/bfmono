#! /usr/bin/env -S bff

import { register } from "infra/bff/bff.ts";
import { getLogger } from "packages/logger/logger.ts";
import { runEval } from "packages/bolt-foundry/evals/eval.ts";
import startSpinner from "lib/terminalSpinner.ts";
import {
  printKeyValueTable,
  printTable,
} from "packages/bolt-foundry/evals/printHelpers.ts";

const logger = getLogger(import.meta);

export async function evalCommand(options: string[]): Promise<number> {
  // Parse command line arguments
  const args: Record<string, string> = {};
  let i = 0;

  while (i < options.length) {
    const arg = options[i];

    if (arg === "--input" || arg === "-i") {
      args.inputFile = options[++i];
    } else if (arg === "--deck" || arg === "-d") {
      args.deckFile = options[++i];
    } else if (arg === "--model" || arg === "-m") {
      args.model = options[++i] || "gpt-4o";
    } else if (arg === "--output" || arg === "-o") {
      args.outputFile = options[++i];
    } else if (arg === "--help" || arg === "-h") {
      printHelp();
      return 0;
    } else {
      logger.error(`Unknown argument: ${arg}`);
      printHelp();
      return 1;
    }
    i++;
  }

  // Validate required arguments
  if (!args.inputFile || !args.deckFile) {
    logger.error("Missing required arguments: --input and --deck");
    printHelp();
    return 1;
  }

  // Set default model if not provided
  if (!args.model) {
    args.model = "openai/gpt-4o";
  }
  logger.debug(`Running evaluation`);
  logger.debug(`Input: ${args.inputFile}`);
  logger.debug(`Deck: ${args.deckFile}`);
  logger.debug(`Model: ${args.model}`);

  printKeyValueTable("Configuration", {
    "Input File": args.inputFile,
    "Deck File": args.deckFile,
    "Model": args.model,
    "Output": args.outputFile ?? "stdout",
  });

  let stopSpinner: (() => void) | undefined;
  try {
    stopSpinner = startSpinner();
    const results = await runEval({
      inputFile: args.inputFile,
      deckFile: args.deckFile,
      model: args.model,
    });
    if (stopSpinner) stopSpinner();

    if (args.outputFile) {
      const output = results.map((r) => JSON.stringify(r)).join("\n");
      await Deno.writeTextFile(args.outputFile, output);
      logger.info(`Results written to ${args.outputFile}`);
    } else {
      printTable(
        `Evaluation Results (${results.length} samples)`,
        results.map((r) => ({
          "Sample ID": r.id ?? "",
          "Score": r.score,
          "Latency (ms)": r.latencyInMs,
          "Notes": r.output.notes || "",
        })),
      );

      const scores = results.map((r) => r.score as number);
      const avgScore = scores.reduce((a, b) => a + b, 0) / scores.length;
      const avgLatency =
        results.reduce((a, b) => a + b.latencyInMs, 0) / results.length;

      printTable("Summary Statistics", [
        { Metric: "Average Score", Value: avgScore },
        { Metric: "Average Latency (ms)", Value: avgLatency },
        { Metric: "Total Samples", Value: results.length },
      ]);

      const resultsWithGroundTruth = results.filter((r) =>
        r.sampleMetadata && "groundTruthScore" in r.sampleMetadata
      );

      if (resultsWithGroundTruth.length > 0) {
        let exactMatches = 0;
        let withinOne = 0;
        let totalError = 0;

        for (const result of resultsWithGroundTruth) {
          const groundTruth = result.sampleMetadata?.groundTruthScore as number;
          const diff = Math.abs(result.score - groundTruth);

          if (diff === 0) exactMatches++;
          if (diff <= 1) withinOne++;
          totalError += diff;
        }

        const exactAccuracy =
          (exactMatches / resultsWithGroundTruth.length * 100);
        const withinOneAccuracy =
          (withinOne / resultsWithGroundTruth.length * 100);
        const avgError = totalError / resultsWithGroundTruth.length;

        printTable("Judge Calibration Metrics", [
          {
            Metric: "Exact Match Rate (%)",
            Value: exactAccuracy,
            Count: `${exactMatches}/${resultsWithGroundTruth.length}`,
          },
          {
            Metric: "Within ±1 Accuracy (%)",
            Value: withinOneAccuracy,
            Count: `${withinOne}/${resultsWithGroundTruth.length}`,
          },
          {
            Metric: "Average Absolute Error",
            Value: avgError,
          },
          {
            Metric: "Total Samples with Ground Truth",
            Value: resultsWithGroundTruth.length,
          },
        ]);

        const disagreements = resultsWithGroundTruth.filter((r) =>
          r.score !== (r.sampleMetadata?.groundTruthScore as number)
        );

        if (disagreements.length > 0) {
          printTable(
            "Disagreements",
            disagreements
              .map((result) => {
                const groundTruth = result.sampleMetadata
                  ?.groundTruthScore as number;
                const diff = Math.abs(result.score - groundTruth);
                return {
                  "Sample ID": result.id ?? "",
                  "Ground Truth": groundTruth,
                  "Judge Score": result.score,
                  "Abs Diff": diff,
                };
              })
              .sort((a, b) => (b["Abs Diff"] as number) - (a["Abs Diff"] as number)),
          );
        }
      }
    }

    return 0;
  } catch (error) {
    if (stopSpinner) stopSpinner();
    logger.error(`Evaluation failed: ${error}`);
    return 1;
  }
}

function printHelp() {
  logger.info(`
Usage: bff eval [options]

Run LLM evaluation on a dataset using a judge deck.

Options:
  -i, --input <file>    Input JSONL file with evaluation samples (required)
  -d, --deck <file>     Deck file with evaluation criteria (required)
  -m, --model <model>   Model to use for evaluation (default: openai/gpt-4o)
  -o, --output <file>   Output file for results (optional, defaults to console)
  -h, --help            Show this help message

Example:
  bff eval --input ./data/samples.jsonl --deck ./decks/json-validator.ts
  bff eval -i samples.jsonl -d validator.ts -m anthropic/claude-3-opus -o results.jsonl
`);
}

register(
  "eval",
  "Run LLM evaluation on a dataset",
  evalCommand,
  [],
  false, // Not AI-safe since it calls external APIs
);
