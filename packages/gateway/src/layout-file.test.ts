import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ProgramLayout } from "@twincat-ts/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LayoutFile } from "./layout-file.ts";

/** A generated layout module whose only symbol is `path`. */
function moduleWith(path: string): string {
  return `export const layout = { types: {}, symbols: { "${path}": "INT" } };\n`;
}

let folder = "";
let file: LayoutFile;

/** Watches `file`, recording the symbols of each layout and each error. */
function watched() {
  const layouts: string[][] = [];
  const errors: unknown[] = [];
  file.watch({
    onLayout: (layout: ProgramLayout) => layouts.push(Object.keys(layout.symbols)),
    onError: (error) => errors.push(error),
  });
  return { layouts, errors };
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "twincat-ts-layout-"));
  file = new LayoutFile(join(folder, "layout.mjs"));
  await writeFile(file.path, moduleWith("MAIN.a"));
});

afterEach(async () => {
  file.close();
  await rm(folder, { recursive: true, force: true });
});

describe("LayoutFile", () => {
  it("loads the layout, and rejects a module without one", async () => {
    expect((await file.load()).symbols).toEqual({ "MAIN.a": "INT" });

    await writeFile(file.path, "export const other = 1;\n");

    await expect(file.load()).rejects.toThrow("exports no generated layout table named layout.");
  });

  it("delivers each changed layout, and nothing for a write of the same content", async () => {
    await file.load();
    const { layouts, errors } = watched();

    await writeFile(file.path, moduleWith("MAIN.b"));
    await vi.waitFor(() => {
      expect(layouts).toEqual([["MAIN.b"]]);
    }, 5000);
    await writeFile(file.path, moduleWith("MAIN.b"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    await writeFile(file.path, moduleWith("MAIN.c"));
    await vi.waitFor(() => {
      expect(layouts).toEqual([["MAIN.b"], ["MAIN.c"]]);
    }, 5000);

    expect(errors).toEqual([]);
  });

  it("reports a file it can't use, and takes the next one", async () => {
    await file.load();
    const { layouts, errors } = watched();

    await writeFile(file.path, "export const layout = { types: {");
    await vi.waitFor(() => {
      expect(errors).toHaveLength(1);
    }, 5000);
    await writeFile(file.path, moduleWith("MAIN.b"));

    await vi.waitFor(() => {
      expect(layouts).toEqual([["MAIN.b"]]);
    }, 5000);
  });
});
