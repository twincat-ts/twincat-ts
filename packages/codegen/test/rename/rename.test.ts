import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { ConsumerCompiler, consumerFileName, markedLines } from "./consumer-compiler.ts";

const examplePlcTmcPath = join(import.meta.dirname, "..", "..", "fixtures", "example-plc.tmc");

/** The consumer, kept out of the package's type check because it imports output that exists only once generated. */
const consumerFixturePath = join(import.meta.dirname, "consumer.ts.fixture");

/** Comment ending each consumer line that uses the renamed member. */
const renamedMarker = "// renamed";

/** Member of `ST_ComponentB` the test renames, and its new name. */
const oldName = "fActualSpeed";
const newName = "fActualVelocity";

const examplePlc = await readFile(examplePlcTmcPath, "utf8");
const consumer = await readFile(consumerFixturePath, "utf8");
const compiler = new ConsumerCompiler();

afterAll(async () => {
  await compiler.dispose();
});

describe("renaming a PLC member breaks the consumer's type check", { timeout: 120_000 }, () => {
  it("compiles the consumer clean against the unrenamed output", async () => {
    const errors = await compiler.compile(examplePlc, consumer);

    expect(errors).toEqual([]);
  });

  it("fails on exactly the consumer lines that use the old name", async () => {
    const renamed = renameMember(examplePlc);
    const errors = await compiler.compile(renamed, consumer);
    const expected = markedLines(consumer, renamedMarker).map((line) => ({
      file: consumerFileName,
      line,
      message: expect.stringContaining(`'${oldName}'`) as unknown,
    }));

    expect(renamed).not.toContain(`>${oldName}<`);
    expect(expected.length).toBeGreaterThan(0);
    expect(errors).toEqual(expected);
  });
});

/** `source` with the member renamed in its declaration and in every default value that names it. */
function renameMember(source: string): string {
  const declarationsAndDefaults = new RegExp(`(?<=<Name>\\.?)${oldName}(?=</Name>)`, "g");
  return source.replaceAll(declarationsAndDefaults, newName);
}
