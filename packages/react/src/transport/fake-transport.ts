import type { GatewayMessage } from "@twincat-ts/protocol";

import { type ConnectionState, initialConnectionState } from "./connection-state.ts";
import type { SubscriptionMessage, Transport, Unlisten } from "./transport.ts";

/** A read or write the fake holds open until the test settles it. */
export class PendingRequest<T> {
  /** The symbol path the request targets. */
  readonly path: string;
  /** The value a write carries; `undefined` for a read. */
  readonly value: unknown;
  /** The promise the transport handed to its caller. */
  readonly promise: Promise<T>;
  readonly #resolve: (value: T) => void;
  readonly #reject: (error: Error) => void;

  constructor(path: string, value: unknown) {
    const { promise, resolve, reject } = Promise.withResolvers<T>();
    this.path = path;
    this.value = value;
    this.promise = promise;
    this.#resolve = resolve;
    this.#reject = reject;
  }

  /** Fulfils the caller's promise with `value`. */
  resolve(value: T): void {
    this.#resolve(value);
  }

  /** Rejects the caller's promise with `error`. */
  reject(error: Error): void {
    this.#reject(error);
  }
}

/** An in-memory `Transport` for tests: it records what is sent and delivers what tests inject. */
export class FakeTransport implements Transport {
  #state: ConnectionState = initialConnectionState;
  #sent: SubscriptionMessage[] = [];
  readonly #reads: PendingRequest<unknown>[] = [];
  readonly #writes: PendingRequest<void>[] = [];
  readonly #messageListeners = new Set<(message: GatewayMessage) => void>();
  readonly #stateListeners = new Set<(state: ConnectionState) => void>();

  get state(): ConnectionState {
    return this.#state;
  }

  /** Every subscribe and unsubscribe sent since the last `takeSent`, oldest first. */
  get sent(): readonly SubscriptionMessage[] {
    return this.#sent;
  }

  /** Reads not yet taken by the test, oldest first. */
  get pendingReads(): readonly PendingRequest<unknown>[] {
    return this.#reads;
  }

  /** Writes not yet taken by the test, oldest first. */
  get pendingWrites(): readonly PendingRequest<void>[] {
    return this.#writes;
  }

  send(message: SubscriptionMessage): void {
    this.#sent.push(message);
  }

  read(path: string): Promise<unknown> {
    const request = new PendingRequest<unknown>(path, undefined);
    this.#reads.push(request);
    return request.promise;
  }

  write(path: string, value: unknown): Promise<void> {
    const request = new PendingRequest<void>(path, value);
    this.#writes.push(request);
    return request.promise;
  }

  onMessage(listener: (message: GatewayMessage) => void): Unlisten {
    this.#messageListeners.add(listener);
    return () => {
      this.#messageListeners.delete(listener);
    };
  }

  onStateChange(listener: (state: ConnectionState) => void): Unlisten {
    this.#stateListeners.add(listener);
    return () => {
      this.#stateListeners.delete(listener);
    };
  }

  /** Delivers `message` to every message listener, as if the gateway sent it. */
  emit(message: GatewayMessage): void {
    // Copy first, so a listener that unlistens during delivery does not skip the next one.
    for (const listener of [...this.#messageListeners]) {
      listener(message);
    }
  }

  /** Moves to `state` and notifies the state listeners; repeating the current state is a no-op. */
  setState(state: ConnectionState): void {
    if (state === this.#state) {
      return;
    }

    this.#state = state;
    for (const listener of [...this.#stateListeners]) {
      listener(state);
    }
  }

  /** Returns the messages sent so far and clears the record. */
  takeSent(): SubscriptionMessage[] {
    const sent = this.#sent;
    this.#sent = [];
    return sent;
  }

  /** Removes and returns the oldest pending read of `path`; throws when there is none. */
  takeRead(path: string): PendingRequest<unknown> {
    return takeOldest(this.#reads, path, "read");
  }

  /** Removes and returns the oldest pending write to `path`; throws when there is none. */
  takeWrite(path: string): PendingRequest<void> {
    return takeOldest(this.#writes, path, "write");
  }
}

function takeOldest<T>(
  queue: PendingRequest<T>[],
  path: string,
  op: "read" | "write",
): PendingRequest<T> {
  const index = queue.findIndex((request) => request.path === path);
  const [request] = index === -1 ? [] : queue.splice(index, 1);
  if (request === undefined) {
    throw new Error(`No pending ${op} of ${path}.`);
  }

  return request;
}
