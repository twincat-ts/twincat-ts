import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import ts from "typescript";

import { GeneratedOutput } from "../../src/generate.ts";

/** Name the in-memory compiler config takes, so `extends` and relative paths resolve from this folder whatever the cwd. */
const consumerConfigPath = join(import.meta.dirname, "tsconfig.consumer.json");

/** File name the consumer takes beside the generated output. */
export const consumerFileName = "consumer.ts";

/** One compiler error, reduced to where it is and what it says. */
export interface CompileError {
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

/** Type-checks consumer sources against output generated into temporary directories, which `dispose` removes. */
export class ConsumerCompiler {
  readonly #tempDirs: string[] = [];

  /** Generates `tmc` into a fresh directory beside `consumer`, and type-checks the consumer there. */
  async compile(tmc: string, consumer: string): Promise<readonly CompileError[]> {
    const dir = await mkdtemp(join(tmpdir(), "twincat-ts-rename-"));
    this.#tempDirs.push(dir);
    await GeneratedOutput.fromTmc(tmc).writeTo(dir);
    const consumerPath = join(dir, consumerFileName);
    await writeFile(consumerPath, consumer);
    // NodeNext treats a .ts file as CommonJS unless the nearest package.json says otherwise.
    await writeFile(join(dir, "package.json"), JSON.stringify({ type: "module" }));

    const options = { extends: "./tsconfig.json", files: [consumerPath] };
    const config = ts.parseJsonConfigFileContent(options, ts.sys, import.meta.dirname, undefined, consumerConfigPath);
    const program = ts.createProgram({ rootNames: config.fileNames, options: config.options });
    const diagnostics = [...config.errors, ...ts.getPreEmitDiagnostics(program)];
    return diagnostics.map(toCompileError);
  }

  /** Removes every directory `compile` created. */
  async dispose(): Promise<void> {
    const removals = this.#tempDirs.map((dir) => rm(dir, { recursive: true, force: true }));
    await Promise.all(removals);
  }
}

/** One-based numbers of the lines of `source` that end in `marker`. */
export function markedLines(source: string, marker: string): number[] {
  const lines = source.split("\n");
  return lines.flatMap((text, index) => (text.trimEnd().endsWith(marker) ? [index + 1] : []));
}

function toCompileError(diagnostic: ts.Diagnostic): CompileError {
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
  const { file, start } = diagnostic;
  if (file === undefined || start === undefined) {
    return { file: "", line: 0, message };
  }

  const { line } = file.getLineAndCharacterOfPosition(start);
  return { file: basename(file.fileName), line: line + 1, message };
}
