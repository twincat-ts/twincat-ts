#!/usr/bin/env node
import { join } from "node:path";
import { parseArgs } from "node:util";

import { defaultRootName } from "./emit/tree/emit-index.ts";
import { generate, type GenerateOptions, type GenerateResult } from "./generate.ts";

/** Process exit codes of the CLI. */
export const ExitCode = {
  /** Generated, possibly with warnings. */
  ok: 0,
  /** The run failed, such as on an unreadable `.tmc`. */
  failed: 1,
  /** The arguments were wrong. */
  usage: 2,
} as const;

export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];

/** Where the CLI prints: progress to `log`, emitter warnings to `warn`, failures to `error`. */
export interface CliConsole {
  log(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

/** The one command the CLI runs. */
const genCommand = "gen";

const usage = `Usage: twincat-ts ${genCommand} --tmc <path> --out <dir> [--root <name>] (default root: ${defaultRootName})`;

/** Arguments the CLI cannot run with; its message says what is wrong. */
class UsageError extends Error {}

/** Runs the CLI on `args`, the arguments after the script path, and returns its exit code; warnings never fail it. */
export async function runCli(args: readonly string[], output: CliConsole = console): Promise<ExitCode> {
  let options: GenerateOptions | undefined;
  try {
    options = parseGenArgs(args);
  } catch (error) {
    if (!(error instanceof UsageError)) {
      throw error;
    }

    output.error(error.message);
    output.error(usage);
    return ExitCode.usage;
  }

  if (options === undefined) {
    output.log(usage);
    return ExitCode.ok;
  }

  try {
    const result = await generate(options);
    report(result, options.outDir, output);
    return ExitCode.ok;
  } catch (error) {
    output.error(`twincat-ts ${genCommand} failed: ${messageOf(error)}`);
    return ExitCode.failed;
  }
}

/** The options `args` ask for, or undefined when they ask for help; throws `UsageError` when they are wrong. */
function parseGenArgs(args: readonly string[]): GenerateOptions | undefined {
  const { values, positionals } = parseOrThrow(args);
  if (values.help) {
    return undefined;
  }

  const [command, ...extra] = positionals;
  if (command !== genCommand) {
    throw new UsageError(command === undefined ? "Missing the command." : `Unknown command "${command}".`);
  }

  if (extra.length > 0) {
    throw new UsageError(`Unexpected argument "${extra.join(" ")}".`);
  }

  if (values.tmc === undefined || values.out === undefined) {
    throw new UsageError("Both --tmc and --out are required.");
  }

  return { tmcPath: values.tmc, outDir: values.out, rootName: values.root };
}

function parseOrThrow(args: readonly string[]) {
  try {
    return parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        tmc: { type: "string" },
        out: { type: "string" },
        root: { type: "string", default: defaultRootName },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    throw new UsageError(messageOf(error));
  }
}

function report(result: GenerateResult, outDir: string, output: CliConsole): void {
  const { files, warnings } = result.output;
  for (const warning of warnings) {
    output.warn(`warning: ${warning.toString()}`);
  }

  for (const path of result.written) {
    output.log(`wrote ${join(outDir, path)}`);
  }

  const unchanged = files.length - result.written.length;
  const counts = `${String(result.written.length)} written, ${String(unchanged)} unchanged, ${String(warnings.length)} warnings`;
  output.log(`Generated ${String(files.length)} files in ${outDir}: ${counts}.`);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

if (import.meta.main) {
  process.exitCode = await runCli(process.argv.slice(2));
}
