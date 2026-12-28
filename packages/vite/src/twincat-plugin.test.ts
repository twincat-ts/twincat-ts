import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createServer, type HotPayload, type ViteDevServer } from "vite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { twincat } from "./twincat-plugin.ts";

const fixture = join(import.meta.dirname, "../../codegen/fixtures/example-plc.tmc");

/** Long enough for the watcher, the wait after a write and one run. */
const waitOptions = { timeout: 10_000, interval: 25 };

let folder = "";
let source = "";
let server: ViteDevServer | undefined;

/** A dev server with the plugin over `folder`, with its page's modules loaded, recording what it sends the browser. */
async function startServer(): Promise<HotPayload[]> {
  server = await createServer({
    root: folder,
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true, ws: false },
    optimizeDeps: { noDiscovery: true },
    resolve: { alias: { "@twincat-ts/react": join(folder, "src/react-stub.ts") } },
    plugins: [twincat({ tmc: "Plc.tmc", out: "src/plc" })],
  });
  const { client } = server.environments;
  for (const url of ["/src/main.ts", "/src/plc/index.ts", "/src/plc/types.ts", "/src/plc/descriptor.ts"]) {
    await client.transformRequest(url);
  }

  const sent: HotPayload[] = [];
  vi.spyOn(client.hot, "send").mockImplementation((payload: HotPayload | string) => {
    if (typeof payload !== "string") {
      sent.push(payload);
    }
  });
  return sent;
}

/** Writes the example `.tmc` with the symbol `MAIN.Speed` renamed to `name`, as a build does. */
function build(name: string): Promise<void> {
  return writeFile(join(folder, "Plc.tmc"), source.replaceAll("<Name>MAIN.Speed</Name>", `<Name>MAIN.${name}</Name>`));
}

function layout(): Promise<string> {
  return readFile(join(folder, "src/plc/layout.ts"), "utf8");
}

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), "twincat-ts-vite-")));
  source = await readFile(fixture, "utf8");
  await writeFile(join(folder, "index.html"), `<script type="module" src="/src/main.ts"></script>`);
  await mkdir(join(folder, "src"));
  await writeFile(join(folder, "src/main.ts"), `import { PLC } from "./plc/index.ts";\nconsole.log(PLC);\n`);
  await writeFile(join(folder, "src/react-stub.ts"), "export const createRoot = (descriptor) => descriptor;\n");
  await build("Speed");
});

afterEach(async () => {
  vi.restoreAllMocks();
  await server?.close();
  server = undefined;
  await rm(folder, { recursive: true, force: true });
});

describe("twincat", () => {
  it("generates before the server serves the page", async () => {
    await startServer();

    expect(await layout()).toContain('"MAIN.Speed"');
  });

  it("regenerates and only ever reloads the whole page when a build changes the types", async () => {
    const sent = await startServer();

    await build("Velocity");
    await vi.waitFor(async () => {
      expect(await layout()).toContain('"MAIN.Velocity"');
      expect(sent).not.toEqual([]);
    }, waitOptions);

    expect(new Set(sent.map((payload) => payload.type))).toEqual(new Set(["full-reload"]));
  });

  it("follows a build that replaces the .tmc instead of writing into it", async () => {
    await startServer();
    const replacement = join(folder, "Plc.tmp");

    for (const name of ["First", "Second"]) {
      await writeFile(replacement, source.replaceAll("<Name>MAIN.Speed</Name>", `<Name>MAIN.${name}</Name>`));
      await rm(join(folder, "Plc.tmc"));
      await rename(replacement, join(folder, "Plc.tmc"));
      await vi.waitFor(async () => {
        expect(await layout()).toContain(`"MAIN.${name}"`);
      }, waitOptions);
    }
  });

  it("shows why in the browser when a build leaves a .tmc it can't use, and reloads once it can", async () => {
    const sent = await startServer();
    const before = await layout();

    await writeFile(join(folder, "Plc.tmc"), source.slice(0, source.length / 2));
    await vi.waitFor(() => {
      expect(sent.map((payload) => payload.type)).toEqual(["error"]);
    }, waitOptions);
    expect(await layout()).toBe(before);

    await build("Speed");

    await vi.waitFor(() => {
      expect(sent.map((payload) => payload.type)).toEqual(["error", "full-reload"]);
    }, waitOptions);
  });

  it("stays out of a production build and of Vitest", () => {
    const { apply } = twincat({ tmc: "Plc.tmc", out: "src/plc" });
    if (typeof apply !== "function") {
      throw new Error("The plugin decides by the command and the mode.");
    }

    expect(apply({}, { command: "serve", mode: "development" })).toBe(true);
    expect(apply({}, { command: "build", mode: "production" })).toBe(false);
    expect(apply({}, { command: "serve", mode: "test" })).toBe(false);
    expect(apply({}, { command: "serve", mode: "production", isPreview: true })).toBe(false);
  });
});
