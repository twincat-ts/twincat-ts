import type { GatewayMessage, ReadableMessage, UnreadableMessage } from "@twincat-ts/protocol";
import { action, makeObservable, observable, observableRef } from "mobx";

import { ConnectionState } from "../transport/connection-state.ts";
import type { Transport, Unlisten } from "../transport/transport.ts";
import { PathAtom, type PathUnreadable, type Receipt, type Sample } from "./path-atom.ts";
import { SubscriptionBatch } from "./subscription-batch.ts";

type ValuesMessage = Extract<GatewayMessage, { op: "values" }>;
type StatusMessage = Extract<GatewayMessage, { op: "status" }>;

/** The PLC's run state as the gateway last reported it. */
export type PlcRunState = StatusMessage["plc"];

const noPaths: readonly string[] = [];
const noPathSet: ReadonlySet<string> = new Set();

type ObservableMembers =
  | "connection"
  | "plc"
  | "mismatched"
  | "mismatchedSet"
  | "session"
  | "runPhase"
  | "applyValues"
  | "applyStatus"
  | "applyUnreadable"
  | "applyReadable"
  | "setConnection"
  | "beginSession"
  | "release";

/** The client's PLC state: values by path, the connection state and the mismatched paths, fed by one `Transport`. */
export class PlcStore {
  private connection: ConnectionState;
  private plc: PlcRunState | undefined = undefined;
  private mismatched: readonly string[] = noPaths;
  private mismatchedSet: ReadonlySet<string> = noPathSet;
  private session = 0;
  private runPhase = 0;
  readonly #transport: Transport;
  readonly #atoms = new Map<string, PathAtom>();
  readonly #batch: SubscriptionBatch;
  readonly #unlisten: readonly Unlisten[];

  constructor(transport: Transport) {
    this.#transport = transport;
    this.connection = transport.state;
    this.#batch = new SubscriptionBatch(
      (message) => {
        transport.send(message);
      },
      (paths) => {
        this.release(paths);
      },
    );

    makeObservable<PlcStore, ObservableMembers>(this, {
      connection: observable,
      plc: observable,
      mismatched: observableRef,
      mismatchedSet: observableRef,
      session: observable,
      runPhase: observable,
      applyValues: action,
      applyStatus: action,
      applyUnreadable: action,
      applyReadable: action,
      setConnection: action,
      beginSession: action,
      release: action,
    });

    this.#unlisten = [
      transport.onMessage((message) => {
        this.#receive(message);
      }),
      transport.onStateChange((state) => {
        this.setConnection(state);
      }),
    ];
  }

  /** The transport's connection state; values are current only while it is `live`. */
  get connectionState(): ConnectionState {
    return this.connection;
  }

  /** The PLC's run state from the `status` after the latest `hello`; `undefined` until one arrives and while no socket is open. */
  get plcState(): PlcRunState | undefined {
    return this.plc;
  }

  /** The paths the current session's latest `status` names as not matching the generated types; the same array until it changes. */
  get mismatchedPaths(): readonly string[] {
    return this.mismatched;
  }

  /** Counts gateway sessions: it advances on each `hello`, so a sample from an earlier session predates the last resubscribe. */
  get currentSession(): number {
    return this.session;
  }

  /** Counts the PLC's moves between `run` and `stop` or `offline`; a session's first `status` is not one. */
  get currentRunPhase(): number {
    return this.runPhase;
  }

  /** The latest value of `path`, or `undefined` when none has arrived; observing it subscribes the path. */
  sample(path: string): Sample | undefined {
    return this.#atom(path).sample;
  }

  /** Whether the latest `status` names `path` as no longer matching the generated types. */
  isMismatched(path: string): boolean {
    return this.mismatchedSet.has(path);
  }

  /** Why the gateway could not subscribe `path`, until a live update, a `readable`, the next `hello` or release clears it; a read does not; observing it subscribes the path. */
  unreadable(path: string): PathUnreadable | undefined {
    return this.#atom(path).unreadable;
  }

  /** The value at `path`, read once without subscribing. */
  read(path: string): Promise<unknown> {
    return this.#transport.read(path);
  }

  /** Writes `value` to `path`; the stored value changes only when the gateway reports it back. */
  write(path: string, value: unknown): Promise<void> {
    return this.#transport.write(path, value);
  }

  /** Stops listening to the transport. */
  dispose(): void {
    for (const unlisten of this.#unlisten) {
      unlisten();
    }
  }

  #atom(path: string): PathAtom {
    const existing = this.#atoms.get(path);
    if (existing !== undefined) {
      return existing;
    }

    const created = new PathAtom(path, this.#batch);
    this.#atoms.set(path, created);
    return created;
  }

  #receive(message: GatewayMessage): void {
    switch (message.op) {
      case "values":
        this.applyValues(message);
        break;
      case "status":
        this.applyStatus(message);
        break;
      case "hello":
        this.beginSession();
        break;
      case "unreadable":
        this.applyUnreadable(message);
        break;
      case "readable":
        this.applyReadable(message);
        break;
      case "result":
      case "pong":
        break;
    }
  }

  private applyValues(message: ValuesMessage): void {
    const receipt: Receipt = { at: Date.now(), session: this.session, runPhase: this.runPhase };
    for (const { path, seq, value } of message.updates) {
      this.#atoms.get(path)?.accept(seq, value, receipt);
    }
  }

  private applyStatus(message: StatusMessage): void {
    const movedRunState = this.plc !== undefined && isRunning(this.plc) !== isRunning(message.plc);
    if (movedRunState) {
      this.runPhase += 1;
    }

    this.plc = message.plc;
    this.mismatched = [...message.mismatched];
    this.mismatchedSet = new Set(message.mismatched);
  }

  private applyUnreadable({ path, reason, adsError }: UnreadableMessage): void {
    this.#atoms.get(path)?.markUnreadable({ reason, adsError });
  }

  // The read the transport makes on `readable` is newer than every update so far, though its `seq` ranks below them.
  private applyReadable({ path }: ReadableMessage): void {
    const atom = this.#atoms.get(path);
    atom?.restartSequence();
    atom?.clearUnreadable();
  }

  private setConnection(state: ConnectionState): void {
    this.connection = state;
    if (state === ConnectionState.connecting || state === ConnectionState.disconnected) {
      this.#clearRunState();
    }
  }

  private release(paths: readonly string[]): void {
    for (const path of paths) {
      this.#atoms.get(path)?.clear();
    }
  }

  // A new gateway session numbers each path from the start again and answers each subscribe afresh.
  private beginSession(): void {
    this.session += 1;
    this.#clearRunState();
    for (const atom of this.#atoms.values()) {
      atom.restartSequence();
      atom.clearUnreadable();
    }
  }

  // Runs inside the calling action; the shared empties keep `mismatchedPaths` referentially stable.
  #clearRunState(): void {
    this.plc = undefined;
    this.mismatched = noPaths;
    this.mismatchedSet = noPathSet;
  }
}

function isRunning(plc: PlcRunState): boolean {
  return plc === "run";
}
