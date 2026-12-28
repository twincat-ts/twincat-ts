/**
 * The live client `build_example.reconnect` drives: one connection that must see fresh `values` frames after a PLC Stop/Run, with no new socket.
 * It reads the commands `stopped` and `running` from stdin and writes one JSON event per line to stdout; run it through that module.
 */
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

import { PLC } from "../../hmi/src/generated/plc/index.ts";
import { type GatewayMessage, decode } from "../../../packages/protocol/src/index.ts";
import { connect, ConnectionState, type LeafNode, type PlcConnection } from "../../../packages/react/src/index.ts";

type Reaction = <T>(expression: () => T, effect: (value: T) => void) => () => void;

// The repo root declares no mobx, and observing has to go through the instance the runtime's store reports to.
const runtimeRequire = createRequire(new URL("../../../packages/react/package.json", import.meta.url));
const { reaction } = runtimeRequire("mobx") as { reaction: Reaction };

/** The URL the gateway listens on with its default listen options. */
const gatewayUrl = "ws://127.0.0.1:8851";

const CONNECT_TIMEOUT_MS = 30_000;
const PLC_STATE_TIMEOUT_MS = 15_000;
const RESUME_TIMEOUT_MS = 15_000;
const POLL_MS = 20;

/** [ms] How long frames already in flight when the gateway reports Stop get to land before the hold starts. */
const STOP_SETTLE_MS = 500;

/** [ms] How long `MAIN.i` is watched for movement while the PLC is stopped. */
const STOP_HOLD_MS = 3000;

/** How many fresh `values` frames of `MAIN.i` count as resumed. */
const FRESH_REQUIRED = 20;

/** One past the largest `UDINT`, where the written value wraps. */
const UDINT_RANGE = 2 ** 32;

/** One update of one path, as a `values` frame carried it. */
interface FrameUpdate {
  /** Per-path sequence number the gateway stamped; a catch-up read arrives as a `result` frame and never lands here. */
  readonly seq: number;
  readonly value: unknown;
  /** [ms since the epoch] When the frame arrived. */
  readonly at: number;
}

/** Counts the sockets the runtime opens and keeps every `values` frame they carry, so a data notification can be told from a status or a read. */
class FrameLog {
  socketsOpened = 0;
  readonly #updates = new Map<string, FrameUpdate[]>();

  /** Opens the socket the runtime asks for, with this log listening on it. */
  readonly createSocket = (url: string): WebSocket => {
    this.socketsOpened += 1;
    const socket = new WebSocket(url);
    socket.addEventListener("message", (event: MessageEvent<unknown>) => {
      this.#record(event.data);
    });
    return socket;
  };

  /** How many updates of `path` have arrived. */
  count(path: string): number {
    return this.#updates.get(path)?.length ?? 0;
  }

  /** The updates of `path` past the first `skip`, oldest first. */
  since(path: string, skip: number): readonly FrameUpdate[] {
    return this.#updates.get(path)?.slice(skip) ?? [];
  }

  /** The latest update of `path`. */
  last(path: string): FrameUpdate | undefined {
    return this.#updates.get(path)?.at(-1);
  }

  #record(data: unknown): void {
    if (!(data instanceof ArrayBuffer)) {
      return;
    }

    const message = decode(data) as GatewayMessage;
    if (message.op !== "values") {
      return;
    }

    for (const { path, seq, value } of message.updates) {
      const updates = this.#updates.get(path) ?? [];
      updates.push({ seq, value, at: Date.now() });
      this.#updates.set(path, updates);
    }
  }
}

/** Resolves once `condition` holds; rejects naming `description` after `timeoutMs`. */
async function until(condition: () => boolean, timeoutMs: number, description: string): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!condition()) {
    if (performance.now() >= deadline) {
      throw new Error(`Timed out after ${String(timeoutMs)} ms waiting for ${description}.`);
    }

    await delay(POLL_MS);
  }
}

/** True when each update's `seq` and value rise from the one before; the first may repeat `after`, as a re-opened notification may report the value it opened on. */
function risingPast(after: number, updates: readonly FrameUpdate[]): boolean {
  return updates.every((update, index) => {
    const previous = updates[index - 1];
    if (previous === undefined) {
      return Number(update.value) >= after;
    }

    return update.seq > previous.seq && Number(update.value) > Number(previous.value);
  });
}

/** One connection through a PLC Stop/Run: what it saw before, during and after the stopped window. */
class ReconnectCheck {
  readonly #frames = new FrameLog();
  readonly #connection: PlcConnection;
  readonly #stopObserving: readonly (() => void)[];
  /** Changes every PLC cycle, so a notification of it after Run is new data. */
  readonly #changing: LeafNode<number> = PLC.MAIN.i;
  /** Changes only when written, so a notification of it after Run shows a quiet subscription came back too. */
  readonly #quiet: LeafNode<number> = PLC.MAIN.MyNewTest17;
  #readySession = 0;
  #readyRunPhase = 0;
  #heldCount = 0;
  #heldValue = 0;

  constructor() {
    this.#connection = connect(PLC, { url: gatewayUrl, createSocket: this.#frames.createSocket });
    this.#stopObserving = [this.#changing, this.#quiet].map((node) =>
      reaction(
        () => node.value,
        () => undefined,
      ),
    );
  }

  /** Waits for live values from a PLC in Run, and describes them. */
  async ready(): Promise<object> {
    const { store } = this.#connection;
    const frames = this.#frames;
    const changingPath = this.#changing.path;
    const quietPath = this.#quiet.path;
    const flowing = (): boolean => frames.count(changingPath) >= FRESH_REQUIRED && frames.count(quietPath) >= 1;
    const isLive = (): boolean => store.connectionState === ConnectionState.live && store.plcState === "run";
    await until(() => isLive() && flowing(), CONNECT_TIMEOUT_MS, "live values with the PLC in Run");

    this.#readySession = store.currentSession;
    this.#readyRunPhase = store.currentRunPhase;
    return {
      event: "ready",
      gatewayStatus: store.plcState,
      socketsOpened: frames.socketsOpened,
      framesOfChanging: frames.count(changingPath),
      lastValue: frames.last(changingPath)?.value,
      lastSeq: frames.last(changingPath)?.seq,
    };
  }

  /** Waits for the gateway to report Stop, then watches `MAIN.i` for movement over the hold. */
  async holdStopped(): Promise<object> {
    const { store } = this.#connection;
    const frames = this.#frames;
    const path = this.#changing.path;
    await until(() => store.plcState === "stop", PLC_STATE_TIMEOUT_MS, "the gateway to report Stop");
    await delay(STOP_SETTLE_MS);

    this.#heldCount = frames.count(path);
    this.#heldValue = Number(frames.last(path)?.value);
    await delay(STOP_HOLD_MS);

    const duringHold = frames.since(path, this.#heldCount);
    const moved = duringHold.some((update) => Number(update.value) !== this.#heldValue);
    if (moved) {
      throw new Error(`MAIN.i moved during the stopped hold: ${JSON.stringify(duringHold)}`);
    }

    this.#heldCount = frames.count(path);
    return {
      event: "stopped",
      gatewayStatus: store.plcState,
      holdMs: STOP_HOLD_MS,
      framesDuringHold: duringHold.length,
      heldValue: this.#heldValue,
      socketsOpened: frames.socketsOpened,
    };
  }

  /** Waits for fresh `values` frames after Run, and checks them, the store and the connection. */
  async resumed(): Promise<object> {
    const { store } = this.#connection;
    const frames = this.#frames;
    const path = this.#changing.path;
    await until(() => frames.count(path) - this.#heldCount >= FRESH_REQUIRED, RESUME_TIMEOUT_MS, `${String(FRESH_REQUIRED)} fresh values of ${path}`);

    const fresh = frames.since(path, this.#heldCount);
    const failures = this.#failures(fresh);
    const quietResumed = await this.#quietSubscriptionResumes();
    if (!quietResumed) {
      failures.push("The write to MAIN.MyNewTest17 brought no notification with the written value.");
    }

    return {
      event: "resumed",
      passed: failures.length === 0,
      failures,
      gatewayStatus: store.plcState,
      freshFrames: fresh.length,
      firstFreshAt: fresh[0]?.at,
      firstFreshValue: fresh[0]?.value,
      lastFreshValue: fresh.at(-1)?.value,
      storeValue: this.#changing.value,
      quietResumed,
      socketsOpened: frames.socketsOpened,
      sessionsAdvanced: store.currentSession - this.#readySession,
      runPhasesAdvanced: store.currentRunPhase - this.#readyRunPhase,
    };
  }

  /** Stops observing and closes the connection. */
  close(): void {
    this.#stopObserving.forEach((stop) => {
      stop();
    });
    this.#connection.close();
  }

  #failures(fresh: readonly FrameUpdate[]): string[] {
    const { store } = this.#connection;
    const frames = this.#frames;
    const checks: readonly (readonly [string, boolean])[] = [
      ["The gateway reports the PLC in Run.", store.plcState === "run"],
      ["The connection stayed live.", store.connectionState === ConnectionState.live],
      ["The runtime opened one socket.", frames.socketsOpened === 1],
      ["The gateway session did not change.", store.currentSession === this.#readySession],
      ["The store saw the PLC go to Stop and back.", store.currentRunPhase === this.#readyRunPhase + 2],
      ["Fresh values rise past the stopped value, each with a higher seq.", risingPast(this.#heldValue, fresh)],
      ["The store holds the latest frame's value.", this.#changing.value === frames.last(this.#changing.path)?.value],
      ["The store calls the latest value current.", this.#changing.lastUpdate?.current === true],
    ];
    return checks.filter(([, held]) => !held).map(([check]) => `Failed: ${check}`);
  }

  /** Writes the quiet path, waits for the notification carrying the value, then restores what it held. */
  async #quietSubscriptionResumes(): Promise<boolean> {
    const path = this.#quiet.path;
    const original = await this.#quiet.read();
    const written = (original + 1) % UDINT_RANGE;
    const before = this.#frames.count(path);
    await this.#quiet.set(written);

    try {
      const arrived = (): boolean => this.#frames.since(path, before).some((update) => update.value === written);
      await until(arrived, RESUME_TIMEOUT_MS, `the notification of ${path} carrying ${String(written)}`);
      return this.#quiet.value === written;
    } catch {
      return false;
    } finally {
      await this.#quiet.set(original);
    }
  }
}

/** The driver's end of the link: commands from stdin, events to stdout. */
class DriverLink {
  readonly #lines = createInterface({ input: process.stdin });
  readonly #commands = this.#lines[Symbol.asyncIterator]();

  /** Writes one event as a JSON line. */
  emit(event: object): void {
    process.stdout.write(`${JSON.stringify(event)}\n`);
  }

  /** Waits for the driver to send `command`; throws on any other line or when stdin closes. */
  async expect(command: string): Promise<void> {
    const { done, value } = await this.#commands.next();
    if (done === true || value !== command) {
      throw new Error(`Expected the command ${command} from the driver, got ${done === true ? "end of input" : value}.`);
    }
  }

  close(): void {
    this.#lines.close();
  }
}

async function main(link: DriverLink): Promise<boolean> {
  const check = new ReconnectCheck();

  try {
    link.emit(await check.ready());

    await link.expect("stopped");
    link.emit(await check.holdStopped());

    await link.expect("running");
    const resumed = await check.resumed();
    link.emit(resumed);
    return "passed" in resumed && resumed.passed === true;
  } finally {
    check.close();
  }
}

const link = new DriverLink();

try {
  process.exitCode = (await main(link)) ? 0 : 1;
} catch (error) {
  link.emit({ event: "failed", reason: String(error) });
  process.exitCode = 1;
} finally {
  link.close();
}
