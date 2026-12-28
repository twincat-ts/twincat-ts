import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { generate, GeneratedOutput } from "./generate.ts";

const samplePath = join(import.meta.dirname, "..", "fixtures", "sample.tmc");
const sample = await readFile(samplePath, "utf8");

let outDir: string;

beforeEach(async () => {
  outDir = await mkdtemp(join(tmpdir(), "twincat-ts-generate-"));
});

afterEach(async () => {
  await rm(outDir, { recursive: true, force: true });
});

describe("GeneratedOutput.fromTmc", () => {
  it("emits the types, descriptor, tree type, index and layout files", () => {
    const output = GeneratedOutput.fromTmc(sample);
    const paths = output.files.map((file) => file.path);

    expect(paths).toEqual(["types.ts", "descriptor.ts", "tree.ts", "index.ts", "layout.ts"]);
  });

  it("reports each warning once, though the types file and the tree both meet the opaque value", () => {
    const output = GeneratedOutput.fromTmc(sample);
    const texts = output.warnings.map(String);

    expect(texts).toEqual([
      "PlcAppSystemInfo.TComSrvPtr is emitted as an opaque type: the .tmc does not define ITComObjectServer.",
    ]);
  });

  it("writes the layout of the types the symbols reach, which the index does not import", () => {
    const output = GeneratedOutput.fromTmc(sample);
    const layout = output.files.find((file) => file.path === "layout.ts")?.contents ?? "";
    const index = output.files.find((file) => file.path === "index.ts")?.contents ?? "";

    expect(layout).toContain("export const layout = {");
    expect(layout).toContain('"MAIN.X": "FB_Axis",');
    expect(index).not.toContain("layout");
  });

  it("exports the tree under the given root name", () => {
    const output = GeneratedOutput.fromTmc(sample, "Line1");
    const index = output.files.find((file) => file.path === "index.ts");

    expect(index?.contents).toContain("export const Line1 = createRoot<PlcTree>(descriptor);");
  });

  it("throws when the root name cannot name a constant", () => {
    expect(() => GeneratedOutput.fromTmc(sample, "class")).toThrow('"class" cannot name the generated root.');
  });
});

describe("GeneratedOutput.writeTo", () => {
  it("writes every file into a fresh directory, creating it", async () => {
    const output = GeneratedOutput.fromTmc(sample);
    const target = join(outDir, "nested", "plc");

    const written = await output.writeTo(target);
    const types = await readFile(join(target, "types.ts"), "utf8");

    expect(written).toEqual(["types.ts", "descriptor.ts", "tree.ts", "index.ts", "layout.ts"]);
    expect(types).toBe(output.files[0]?.contents);
  });

  it("writes only the files whose content changed", async () => {
    const output = GeneratedOutput.fromTmc(sample);
    await output.writeTo(outDir);
    await writeFile(join(outDir, "tree.ts"), "// edited by hand\n");
    const descriptorTime = (await stat(join(outDir, "descriptor.ts"))).mtimeMs;

    const written = await output.writeTo(outDir);
    const descriptorTimeAfter = (await stat(join(outDir, "descriptor.ts"))).mtimeMs;

    expect(written).toEqual(["tree.ts"]);
    expect(descriptorTimeAfter).toBe(descriptorTime);
  });
});

describe("generate", () => {
  it("reads the .tmc, writes the output and returns its warnings", async () => {
    const result = await generate({ tmcPath: samplePath, outDir });

    expect(result.written).toHaveLength(5);
    expect(result.output.warnings.length).toBeGreaterThan(0);
  });

  it("writes nothing on a second run over unchanged input", async () => {
    await generate({ tmcPath: samplePath, outDir });

    const second = await generate({ tmcPath: samplePath, outDir });

    expect(second.written).toEqual([]);
  });

  it("rejects when the .tmc cannot be read", async () => {
    const missing = join(outDir, "missing.tmc");

    await expect(generate({ tmcPath: missing, outDir })).rejects.toThrow("ENOENT");
  });
});
