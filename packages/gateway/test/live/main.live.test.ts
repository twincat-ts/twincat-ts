import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { benchConfigPath, isLive } from "./bench.ts";
import { LiveClient } from "./live-client.ts";
import { within } from "./within.ts";

/** [ms] How long `main.ts` may take to start listening. */
const START_TIMEOUT_MS = 15_000;

/** [ms] How long the gateway may take to reach the PLC and answer. */
const ANSWER_TIMEOUT_MS = 15_000;

const mainPath = join(import.meta.dirname, "../../src/main.ts");

/** The websocket port `main.ts` reports once it listens. */
function listeningPort(gateway: ChildProcess): Promise<number> {
  return new Promise((resolve, reject) => {
    let output = "";
    gateway.stdout?.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      const port = /listening on port (\d+)/.exec(output)?.[1];
      if (port !== undefined) {
        resolve(Number(port));
      }
    });
    gateway.once("exit", (code) => {
      reject(new Error(`main.ts exited with ${String(code)} before listening: ${output}`));
    });
  });
}

describe.skipIf(!isLive)("node src/main.ts with the bench config", () => {
  let gateway: ChildProcess | undefined;

  afterAll(async () => {
    if (gateway?.exitCode !== null) {
      return;
    }

    const exited = once(gateway, "exit");
    gateway.kill();
    await exited;
  });

  it("starts, reaches the PLC and serves a websocket client", async () => {
    gateway = spawn(process.execPath, [mainPath, benchConfigPath], { stdio: ["ignore", "pipe", "inherit"] });
    const port = await within(listeningPort(gateway), START_TIMEOUT_MS, "main.ts to listen");
    const client = await LiveClient.connect(port);

    try {
      const hello = await within(client.hello(), ANSWER_TIMEOUT_MS, "hello");
      await within(client.statusAfter(0, "run"), ANSWER_TIMEOUT_MS, "the PLC in Run");
      const count = await within(client.read("MAIN.i"), ANSWER_TIMEOUT_MS, "the read of MAIN.i");

      expect(hello.target).toBe("PLC");
      expect(count).toBeTypeOf("number");
    } finally {
      await client.close();
    }
  }, START_TIMEOUT_MS + 3 * ANSWER_TIMEOUT_MS);
});
