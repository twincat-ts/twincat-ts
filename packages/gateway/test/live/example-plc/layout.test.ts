import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, it } from "vitest";

const goldenPath = join(import.meta.dirname, "../../../../codegen/test/golden/example-plc/layout.ts.golden");

function normalized(text: string): string {
  return text.replaceAll("\r\n", "\n");
}

it("is the layout.ts codegen generates from the example .tmc", async () => {
  const golden = await readFile(goldenPath, "utf8");
  const copy = await readFile(join(import.meta.dirname, "layout.ts"), "utf8");

  expect(normalized(copy)).toBe(normalized(golden));
});
