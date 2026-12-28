import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { emitLayout } from "./emit/layout/emit-layout.ts";
import { emitDescriptor } from "./emit/tree/emit-descriptor.ts";
import { defaultRootName, emitIndex } from "./emit/tree/emit-index.ts";
import { emitTreeType } from "./emit/tree/emit-tree-type.ts";
import { SymbolTree } from "./emit/tree/symbol-tree.ts";
import { type EmittedFile, emitTypes } from "./emit/types/emit-types.ts";
import type { EmitWarning } from "./emit/types/opaque.ts";
import { Program } from "./ir/program.ts";
import { buildProgramLayout } from "./layout/program-layout.ts";

/** Every file generated from one `.tmc`, with the warnings the emitters raised, before anything is written. */
export class GeneratedOutput {
  /** Generated files: the types, the descriptor, the tree type, the index and the layout table. */
  readonly files: readonly EmittedFile[];
  /** One warning per distinct value the emitters could not represent or had to leave out. */
  readonly warnings: readonly EmitWarning[];

  constructor(files: readonly EmittedFile[], warnings: readonly EmitWarning[]) {
    this.files = files;
    this.warnings = warnings;
  }

  /** The output for a `.tmc` document; throws when the document lacks a required element, its layout contradicts itself, or `rootName` cannot name a constant. */
  static fromTmc(source: string, rootName: string = defaultRootName): GeneratedOutput {
    const program = Program.fromTmc(source);
    const types = emitTypes(program);
    const tree = SymbolTree.fromProgram(program);
    const treeType = emitTreeType(tree);
    const layout = emitLayout(buildProgramLayout(program));
    const files = [...types.files, emitDescriptor(tree), treeType.file, emitIndex(rootName), layout];
    const warnings = distinctWarnings([...types.warnings, ...treeType.warnings]);
    return new GeneratedOutput(files, warnings);
  }

  /** Writes each file whose content differs from what `outDir` holds, and returns the paths it wrote. */
  async writeTo(outDir: string): Promise<readonly string[]> {
    const written: string[] = [];
    for (const file of this.files) {
      const target = join(outDir, file.path);
      const current = await readIfPresent(target);
      if (current === file.contents) {
        continue;
      }

      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.contents);
      written.push(file.path);
    }

    return written;
  }
}

/** Where `generate` reads the `.tmc`, where it writes, and what it names the root. */
export interface GenerateOptions {
  /** Path of the `.tmc` file to read. */
  readonly tmcPath: string;
  /** Directory the generated files go to; created when missing. */
  readonly outDir: string;
  /** Name the index file exports the node tree under. */
  readonly rootName?: string;
}

/** What one `generate` run produced and which of its files changed on disk. */
export interface GenerateResult {
  readonly output: GeneratedOutput;
  /** Paths, relative to the output directory, of the files whose content changed and were written. */
  readonly written: readonly string[];
}

/** Reads the `.tmc` at `tmcPath`, generates its files, and writes those whose content changed into `outDir`. */
export async function generate(options: GenerateOptions): Promise<GenerateResult> {
  const source = await readFile(options.tmcPath, "utf8");
  const output = GeneratedOutput.fromTmc(source, options.rootName);
  const written = await output.writeTo(options.outDir);
  return { output, written };
}

/** `warnings` without repeats; the types file and the tree report the same opaque value once each. */
function distinctWarnings(warnings: readonly EmitWarning[]): readonly EmitWarning[] {
  const byText = new Map<string, EmitWarning>();
  for (const warning of warnings) {
    const text = warning.toString();
    if (!byText.has(text)) {
      byText.set(text, warning);
    }
  }

  return [...byText.values()];
}

async function readIfPresent(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return undefined;
    }

    throw error;
  }
}
