import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { TypeRefresh } from "./type-refresh.ts";

const fixture = join(import.meta.dirname, "../../codegen/fixtures/example-plc.tmc");

/** A refresh over a copy of the example `.tmc` in `folder`, recording what it logs and tells. */
function refreshIn(folder: string) {
  const tmcPath = join(folder, "Plc.tmc");
  const outDir = join(folder, "generated");
  const lines: string[] = [];
  const told: string[] = [];
  const refresh = new TypeRefresh({
    generation: { tmcPath, outDir },
    tmcName: "Plc.tmc",
    logger: {
      info: (message) => lines.push(`info: ${message}`),
      warn: (message) => lines.push(`warn: ${message}`),
      error: (message) => lines.push(`error: ${message}`),
    },
    onFailed: (message) => told.push(message),
    onRecovered: () => told.push("recovered"),
  });
  return { refresh, tmcPath, outDir, lines, told };
}

let folder = "";

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "twincat-ts-refresh-"));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe("TypeRefresh", () => {
  it("writes the types and names the files, then says nothing while the .tmc stays the same", async () => {
    const { refresh, tmcPath, outDir, lines } = refreshIn(folder);
    await copyFile(fixture, tmcPath);

    await refresh.run();

    expect(await readFile(join(outDir, "types.ts"), "utf8")).toContain("export interface MAIN");
    expect(lines.at(-1)).toBe(
      "info: PLC types updated from Plc.tmc: types.ts, descriptor.ts, tree.ts, index.ts, layout.ts.",
    );
    expect(lines.filter((line) => line.startsWith("warn: "))).toHaveLength(3);

    lines.length = 0;
    await refresh.run();

    expect(lines).toEqual([]);
  });

  it("keeps the files and says why when the .tmc is cut short", async () => {
    const { refresh, tmcPath, outDir, lines, told } = refreshIn(folder);
    const source = await readFile(fixture, "utf8");
    await writeFile(tmcPath, source);
    await refresh.run();
    const types = await readFile(join(outDir, "types.ts"), "utf8");

    await writeFile(tmcPath, source.slice(0, source.indexOf("</DataTypes>")));
    await refresh.run();

    expect(await readFile(join(outDir, "types.ts"), "utf8")).toBe(types);
    expect(lines.at(-1)).toBe(
      "error: Can't generate the PLC types from Plc.tmc, so the last ones stay in use. The XML document ends before </TcModuleClass>.",
    );
    expect(told).toEqual([]);
  });

  it("logs a missing .tmc without failing", async () => {
    const { refresh, lines } = refreshIn(folder);

    await refresh.run();

    expect(lines).toEqual([expect.stringMatching(/^error: Can't generate the PLC types from Plc\.tmc.*ENOENT/)]);
  });
});
