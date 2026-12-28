import { readdir, readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { goldenCases, goldenSuffix, examplePlcCase } from "./golden-files.ts";

const generated = await Promise.all(
  goldenCases.map(async (goldenCase) => ({ name: goldenCase.name, goldenCase, output: await goldenCase.output() })),
);

describe.each(generated)("golden output of $name (regenerate with `pnpm golden:update`)", ({ goldenCase, output }) => {
  it("has one golden per generated file and no others", async () => {
    const goldens = await readdir(goldenCase.dir);
    const expected = output.files.map((file) => `${file.path}${goldenSuffix}`);

    expect(goldens.toSorted()).toEqual(expected.toSorted());
  });

  it.each(output.files.map((file) => [file.path, file.contents]))("matches the golden for %s", async (path, contents) => {
    const golden = await readFile(goldenCase.goldenPath(path), "utf8");

    expect(contents).toBe(golden);
  });
});

describe("golden warnings", () => {
  it("warns for every example opaque type and shadowed member, and only those", async () => {
    const output = await examplePlcCase.output();

    expect(output.warnings.map(String)).toEqual([
      "PlcAppSystemInfo.TComSrvPtr is emitted as an opaque type: the .tmc does not define ITComObjectServer.",
      'TestGlobals.lastUpdate is reachable only through member(): the node API has a property named "lastUpdate".',
      'ST_ShadowedNames.value is reachable only through member(): the node API has a property named "value".',
    ]);
  });

  it("raises no opaque warning for a pointer, a reference or a union", async () => {
    const output = await examplePlcCase.output();
    const texts = output.warnings.map(String).join("\n");

    expect(texts).not.toMatch(/POINTER TO|REFERENCE TO|UNION|U_Register|NCTOPLC_AXIS_REF_STATE/);
  });
});
