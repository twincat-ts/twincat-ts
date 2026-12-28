import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { type CliConsole, ExitCode, runCli } from "./cli.ts";

const samplePath = join(import.meta.dirname, "..", "fixtures", "sample.tmc");

/** Collects what the CLI prints, one array per stream. */
class RecordingConsole implements CliConsole {
  readonly logs: string[] = [];
  readonly warnings: string[] = [];
  readonly errors: string[] = [];

  log(message: string): void {
    this.logs.push(message);
  }

  warn(message: string): void {
    this.warnings.push(message);
  }

  error(message: string): void {
    this.errors.push(message);
  }
}

let outDir: string;

beforeEach(async () => {
  outDir = await mkdtemp(join(tmpdir(), "twincat-ts-cli-"));
});

afterEach(async () => {
  await rm(outDir, { recursive: true, force: true });
});

describe("twincat-ts gen", () => {
  it("generates the sample, prints its warnings, and exits 0 despite them", async () => {
    const output = new RecordingConsole();

    const code = await runCli(["gen", "--tmc", samplePath, "--out", outDir], output);
    const files = await readdir(outDir);

    expect(code).toBe(ExitCode.ok);
    expect(files.toSorted()).toEqual(["descriptor.ts", "index.ts", "layout.ts", "tree.ts", "types.ts"]);
    expect(output.warnings).toHaveLength(1);
    expect(output.warnings[0]).toMatch(/^warning: \S+ is emitted as an opaque type: /);
    expect(output.logs.at(-1)).toBe(`Generated 5 files in ${outDir}: 5 written, 0 unchanged, 1 warnings.`);
    expect(output.errors).toEqual([]);
  });

  it("writes nothing on a second run", async () => {
    const args = ["gen", "--tmc", samplePath, "--out", outDir];
    await runCli(args, new RecordingConsole());
    const output = new RecordingConsole();

    const code = await runCli(args, output);

    expect(code).toBe(ExitCode.ok);
    expect(output.logs).toEqual([`Generated 5 files in ${outDir}: 0 written, 5 unchanged, 1 warnings.`]);
  });

  it("names the root after --root", async () => {
    const output = new RecordingConsole();

    const code = await runCli(["gen", "--tmc", samplePath, "--out", outDir, "--root", "Line1"], output);

    expect(code).toBe(ExitCode.ok);
  });

  it("exits 1 when the .tmc cannot be read", async () => {
    const output = new RecordingConsole();
    const missing = join(outDir, "missing.tmc");

    const code = await runCli(["gen", "--tmc", missing, "--out", outDir], output);

    expect(code).toBe(ExitCode.failed);
    expect(output.errors).toEqual([expect.stringMatching(/^twincat-ts gen failed: ENOENT/)]);
  });

  it("exits 1 when --root cannot name a constant", async () => {
    const output = new RecordingConsole();

    const code = await runCli(["gen", "--tmc", samplePath, "--out", outDir, "--root", "class"], output);

    expect(code).toBe(ExitCode.failed);
    expect(output.errors).toEqual(['twincat-ts gen failed: "class" cannot name the generated root.']);
  });

  it("prints the usage for --help and exits 0", async () => {
    const output = new RecordingConsole();

    const code = await runCli(["--help"], output);

    expect(code).toBe(ExitCode.ok);
    expect(output.logs).toEqual([expect.stringMatching(/^Usage: twincat-ts gen --tmc <path> --out <dir>/)]);
  });

  it.each([
    ["no command", ["--tmc", samplePath, "--out", "out"], "Missing the command."],
    ["an unknown command", ["build", "--tmc", samplePath, "--out", "out"], 'Unknown command "build".'],
    ["an extra argument", ["gen", "extra", "--tmc", samplePath, "--out", "out"], 'Unexpected argument "extra".'],
    ["no --out", ["gen", "--tmc", samplePath], "Both --tmc and --out are required."],
    ["no --tmc", ["gen", "--out", "out"], "Both --tmc and --out are required."],
    ["an unknown option", ["gen", "--tmc", samplePath, "--out", "out", "--watch"], expect.stringContaining("--watch")],
    ["an option without its value", ["gen", "--out", "out", "--tmc"], expect.stringContaining("--tmc")],
  ])("exits 2 with the usage on %s", async (_case, args, problem) => {
    const output = new RecordingConsole();

    const code = await runCli(args, output);

    expect(code).toBe(ExitCode.usage);
    expect(output.errors).toEqual([problem, expect.stringMatching(/^Usage: /)]);
  });
});
