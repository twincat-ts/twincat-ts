import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { examplePlcCase } from "../golden/golden-files.ts";
import { ConsumerCompiler, consumerFileName, markedLines } from "./consumer-compiler.ts";

/** The consumer, kept out of the package's type check because it imports output that exists only once generated. */
const consumerFixturePath = join(import.meta.dirname, "shadowed-consumer.ts.fixture");

/** Comment ending each consumer line that names a member the struct does not have. */
const unknownMarker = "// unknown";

const tmc = await readFile(examplePlcCase.tmcPath, "utf8");
const consumer = await readFile(consumerFixturePath, "utf8");
const compiler = new ConsumerCompiler();

afterAll(async () => {
  await compiler.dispose();
});

describe("member() on a struct node with shadowed members", { timeout: 120_000 }, () => {
  it("types each shadowed member as its node and rejects only unknown names", async () => {
    const errors = await compiler.compile(tmc, consumer);
    const expected = markedLines(consumer, unknownMarker).map((line) => ({
      file: consumerFileName,
      line,
      message: expect.stringContaining('"nope"') as unknown,
    }));

    expect(expected.length).toBeGreaterThan(0);
    expect(errors).toEqual(expected);
  });
});
