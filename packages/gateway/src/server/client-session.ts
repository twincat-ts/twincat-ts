import { decode, type ClientMessage, type GatewayMessage } from "@twincat-ts/protocol";

import type { AdsPort } from "../ads/ads-port.ts";
import type { AccessPolicy } from "../policy/access-policy.ts";
import type { ValueSink } from "../subscriptions/path-subscription.ts";
import type { PathFailure } from "../subscriptions/subscription-registry.ts";
import { ValueBatcher } from "../subscriptions/value-batcher.ts";
import { parseClientMessage } from "./client-message.ts";
import { answerPing, type PingMessage } from "./heartbeat.ts";

/** Sends one message to the session's client. */
export type MessageSender = (message: GatewayMessage) => void;

/** Receives a failure no client message can carry. */
export type ErrorReporter = (error: unknown) => void;

/** The `result` message that answers a `read` or `write`. */
export type ResultMessage = Extract<GatewayMessage, { op: "result" }>;

/** The shared, ref-counted subscriptions a session adds its client's paths to. */
export interface SessionSubscriptions {
  /** Subscribes `sink` to `paths`, telling it of each path that cannot be subscribed; resolves with the paths whose notification failed to open. */
  subscribe(sink: ValueSink, paths: readonly string[]): Promise<PathFailure[]>;

  /** Unsubscribes `sink` from `paths`; resolves with the paths whose notification failed to close. */
  unsubscribe(sink: ValueSink, paths: readonly string[]): Promise<PathFailure[]>;

  /** Unsubscribes `sink` from every path it holds. */
  unsubscribeAll(sink: ValueSink): Promise<PathFailure[]>;
}

/** What a `ClientSession` serves its client with. */
export interface ClientSessionOptions {
  /** Delivers each message to the client. */
  readonly send: MessageSender;
  /** Target that reads and writes go to. */
  readonly ads: Pick<AdsPort, "read" | "write">;
  /** Subscriptions shared with every other session. */
  readonly subscriptions: SessionSubscriptions;
  /** Decides each read, subscribe and write. */
  readonly policy: AccessPolicy;
  /** Length of the cycle over which the client's value updates gather into one `values` frame. */
  readonly cycleTimeMs: number;
  /** Receives malformed frames, denied subscribe paths and subscription failures. */
  readonly onError: ErrorReporter;
}

/** An operation the client sends that waits its turn behind the ones before it. */
type QueuedMessage = Exclude<ClientMessage, PingMessage>;

/** A read, subscribe or write the access policy refused. */
export class AccessDeniedError extends Error {
  override readonly name = "AccessDeniedError";
}

/**
 * One connected client: decodes its frames, checks each operation with the access policy, and answers by `id`.
 * Operations run one at a time in arrival order, so a client's writes reach the PLC in the order it sent them.
 */
export class ClientSession {
  private readonly send: MessageSender;
  private readonly ads: Pick<AdsPort, "read" | "write">;
  private readonly subscriptions: SessionSubscriptions;
  private readonly policy: AccessPolicy;
  private readonly onError: ErrorReporter;
  private readonly batcher: ValueBatcher;
  private work: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(options: ClientSessionOptions) {
    this.send = options.send;
    this.ads = options.ads;
    this.subscriptions = options.subscriptions;
    this.policy = options.policy;
    this.onError = options.onError;
    this.batcher = new ValueBatcher((message) => {
      this.deliver(message);
    }, options.cycleTimeMs);
  }

  /** True once `close` has been called. */
  get isClosed(): boolean {
    return this.closed;
  }

  /** Decodes one frame and handles its message; a frame that holds no client message goes to `onError`. */
  receive(frame: Uint8Array): void {
    let message: ClientMessage;
    try {
      message = parseClientMessage(decode(frame));
    } catch (error) {
      this.onError(error);
      return;
    }

    this.handle(message);
  }

  /** Answers a `ping` at once and queues any other operation behind the ones received before it. */
  handle(message: ClientMessage): void {
    if (message.op === "ping") {
      this.deliver(answerPing(message));
      return;
    }

    this.enqueue(() => this.perform(message));
  }

  /** Resolves once every operation queued so far has finished. */
  settled(): Promise<void> {
    return this.work;
  }

  /** Stops sending and releases every subscription; queued writes still reach the PLC. */
  async close(): Promise<void> {
    if (this.closed) {
      return this.work;
    }

    this.closed = true;
    this.batcher.dispose();
    const failures = await this.subscriptions.unsubscribeAll(this.batcher);
    this.reportFailures("Unsubscribing from", failures);
    await this.work;
  }

  private perform(message: QueuedMessage): Promise<void> {
    switch (message.op) {
      case "subscribe":
        return this.subscribe(message.paths);
      case "unsubscribe":
        return this.unsubscribe(message.paths);
      case "read":
        return this.read(message.id, message.path);
      case "write":
        return this.write(message.id, message.path, message.value);
    }
  }

  private async subscribe(paths: readonly string[]): Promise<void> {
    const verdicts = await Promise.all(paths.map((path) => Promise.resolve(this.policy.allowRead(path))));
    const allowed = paths.filter((_, index) => verdicts[index] === true);
    const denied = paths.filter((_, index) => verdicts[index] !== true);
    for (const path of denied) {
      const refusal = new AccessDeniedError(`Subscribing to "${path}" is not allowed.`);
      this.onError(refusal);
      this.deliver({ op: "unreadable", path, reason: refusal.message });
    }

    if (this.closed || allowed.length === 0) {
      return;
    }

    const failures = await this.subscriptions.subscribe(this.batcher, allowed);
    this.reportFailures("Subscribing to", failures);
  }

  private async unsubscribe(paths: readonly string[]): Promise<void> {
    if (this.closed) {
      return;
    }

    const failures = await this.subscriptions.unsubscribe(this.batcher, paths);
    this.reportFailures("Unsubscribing from", failures);
  }

  private async read(id: number, path: string): Promise<void> {
    if (this.closed) {
      return;
    }

    try {
      await requireAllowed(this.policy.allowRead(path), `Reading "${path}" is not allowed.`);
      const value = await this.ads.read(path);
      this.deliver({ op: "result", id, value });
    } catch (error) {
      this.deliver(failedResult(id, error));
    }
  }

  private async write(id: number, path: string, value: unknown): Promise<void> {
    try {
      await requireAllowed(this.policy.allowWrite(path, value), `Writing "${path}" is not allowed.`);
      await this.ads.write(path, value);
      this.deliver({ op: "result", id });
    } catch (error) {
      this.deliver(failedResult(id, error));
    }
  }

  private enqueue(task: () => Promise<void>): void {
    this.work = this.work.then(task).catch((error: unknown) => {
      this.onError(error);
    });
  }

  private deliver(message: GatewayMessage): void {
    if (this.closed) {
      return;
    }

    this.send(message);
  }

  private reportFailures(action: string, failures: readonly PathFailure[]): void {
    for (const failure of failures) {
      this.onError(new Error(`${action} "${failure.path}" failed.`, { cause: failure.error }));
    }
  }
}

/** Resolves when `verdict` allows the operation; rejects with `AccessDeniedError` and `message` when it does not. */
async function requireAllowed(verdict: boolean | Promise<boolean>, message: string): Promise<void> {
  if (!(await verdict)) {
    throw new AccessDeniedError(message);
  }
}

function failedResult(id: number, error: unknown): ResultMessage {
  const message = error instanceof Error ? error.message : String(error);
  return { op: "result", id, error: message };
}
