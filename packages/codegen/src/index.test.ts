import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { defaultRootName, EmitWarning, generate, GeneratedOutput } from "./index.ts";

const sample = await readFile(join(import.meta.dirname, "..", "fixtures", "sample.tmc"), "utf8");

describe("the codegen package entry", () => {
  it("exports generate and the output it returns", () => {
    expect(generate).toBeTypeOf("function");
    expect(GeneratedOutput.fromTmc(sample).files).toHaveLength(5);
  });

  it("exports the warning class the output's warnings are instances of", () => {
    const output = GeneratedOutput.fromTmc(sample);

    expect(output.warnings.every((warning) => warning instanceof EmitWarning)).toBe(true);
  });

  it("exports the root name the index uses by default", () => {
    const output = GeneratedOutput.fromTmc(sample);
    const index = output.files.find((file) => file.path === "index.ts");

    expect(index?.contents).toContain(`export const ${defaultRootName} = `);
  });
});
