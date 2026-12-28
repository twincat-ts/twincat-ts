/**
 * Times writes through a running gateway, from `.set()` until the client store holds the written value.
 * Start the gateway with `pnpm dev:gateway` or `pnpm dev:mqtt-gateway`, then run `node example/scripts/clients/latency.ts`; it exits 1 when p95 misses the target or a write fails.
 */
import { createRequire } from "node:module";

import { PLC } from "../../hmi/src/generated/plc/index.ts";
import { connect, ConnectionState, type LeafNode } from "../../../packages/react/src/index.ts";

type Reaction = <T>(expression: () => T, effect: (value: T) => void) => () => void;

// The repo root declares no mobx, and observing has to go through the instance the runtime's store reports to.
const runtimeRequire = createRequire(new URL("../../../packages/react/package.json", import.meta.url));
const { reaction } = runtimeRequire("mobx") as { reaction: Reaction };

/** The URL the gateway listens on with its default listen options. */
const gatewayUrl = "ws://127.0.0.1:8851";

const WRITE_COUNT = 100;

/** [ms] The p95 the round trip must stay under. */
const TARGET_MS = 150;

const CONNECT_TIMEOUT_MS = 30_000;
const UPDATE_TIMEOUT_MS = 5000;
const POLL_MS = 20;

/** One past the largest `UDINT`, where the written values wrap. */
const UDINT_RANGE = 2 ** 32;

/** A value a write is waiting to see in the store. */
interface AwaitedValue {
  readonly value: number;
  readonly resolve: (updatedAt: number) => void;
}

/** Rejects when `promise` has not settled after `timeoutMs`. */
async function within<T>(promise: Promise<T>, timeoutMs: number, description: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Timed out after ${String(timeoutMs)} ms waiting for ${description}.`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Times writes to one node; its lasting observer holds the path's subscription open across writes, as a mounted component does. */
class WriteTimer {
  readonly #node: LeafNode<number>;
  readonly #stopObserving: () => void;
  #awaited: AwaitedValue | undefined = undefined;

  constructor(node: LeafNode<number>) {
    this.#node = node;
    this.#stopObserving = reaction(
      () => node.value,
      (value) => {
        this.#settle(value);
      },
    );
  }

  /** [ms] How long a write of `value` takes to reach the store; `value` must differ from what the path holds. */
  async time(value: number): Promise<number> {
    const { promise, resolve } = Promise.withResolvers<number>();
    this.#awaited = { value, resolve };

    const startedAt = performance.now();
    const written = this.#node.set(value);
    const updated = within(promise, UPDATE_TIMEOUT_MS, `the store update to ${String(value)}`);
    const [updatedAt] = await Promise.all([updated, written]);
    return updatedAt - startedAt;
  }

  close(): void {
    this.#stopObserving();
  }

  #settle(value: number | undefined): void {
    const awaited = this.#awaited;
    if (awaited === undefined || value !== awaited.value) {
      return;
    }

    awaited.resolve(performance.now());
    this.#awaited = undefined;
  }
}

/** The outcome of a run: the round-trip time of each write that completed, and the writes that did not. */
class LatencyFigures {
  /** [ms] Round-trip times, in the order the writes ran. */
  readonly samples: number[] = [];
  /** Why each failed write failed. */
  readonly failures: string[] = [];

  /** [ms] The nearest-rank `rank`th percentile of the samples. */
  percentile(rank: number): number {
    const sorted = this.samples.toSorted((a, b) => a - b);
    const index = Math.ceil((rank / 100) * sorted.length) - 1;
    return sorted[Math.max(index, 0)] ?? Number.NaN;
  }

  /** [ms] The slowest sample. */
  get max(): number {
    return Math.max(...this.samples);
  }

  /** True when every write completed and p95 is under the target. */
  get passed(): boolean {
    return this.failures.length === 0 && this.percentile(95) < TARGET_MS;
  }

  /** The figures as one line. */
  get summary(): string {
    const figures = [this.percentile(50), this.percentile(95), this.max].map((ms) => ms.toFixed(1));
    const [p50, p95, max] = figures;
    const counts = `samples ${String(this.samples.length)}, failed ${String(this.failures.length)}`;
    return `p50 ${String(p50)} ms, p95 ${String(p95)} ms, max ${String(max)} ms, ${counts}, target p95 < ${String(TARGET_MS)} ms.`;
  }
}

/** Resolves once `condition` holds, checking every `POLL_MS`. */
async function connected(condition: () => boolean): Promise<void> {
  const reached = new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      if (condition()) {
        clearInterval(timer);
        resolve();
      }
    }, POLL_MS);
  });
  await within(reached, CONNECT_TIMEOUT_MS, "a live connection, the PLC in Run and a first value");
}

/** Runs every write against `node`, recording a failed write rather than ending the run. */
async function measure(node: LeafNode<number>, timer: WriteTimer, original: number): Promise<LatencyFigures> {
  const figures = new LatencyFigures();
  for (let index = 1; index <= WRITE_COUNT; index += 1) {
    try {
      figures.samples.push(await timer.time((original + index) % UDINT_RANGE));
    } catch (error) {
      figures.failures.push(`Write ${String(index)} to ${node.path}: ${String(error)}`);
    }
  }

  return figures;
}

async function main(): Promise<boolean> {
  // MAIN.impl.st never assigns MyNewTest17, so every update of it comes from a write here.
  const node = PLC.MAIN.MyNewTest17;
  const connection = connect(PLC, { url: gatewayUrl });
  const timer = new WriteTimer(node);

  try {
    const { store } = connection;
    await connected(() => store.connectionState === ConnectionState.live && store.plcState === "run" && node.value !== undefined);

    const original = await node.read();
    try {
      const figures = await measure(node, timer, original);
      console.log(`Timed ${String(WRITE_COUNT)} writes to ${node.path} through ${gatewayUrl}: ${figures.summary}`);
      figures.failures.forEach((failure) => {
        console.error(failure);
      });
      return figures.passed;
    } finally {
      await node.set(original);
    }
  } finally {
    timer.close();
    connection.close();
  }
}

try {
  process.exitCode = (await main()) ? 0 : 1;
} catch (error) {
  console.error("The latency run failed.", error);
  process.exitCode = 1;
}
