import type { GatewayMessage } from "@twincat-ts/protocol";

/** The gateway's answer to one `read` or `write`. */
export type ResultMessage = Extract<GatewayMessage, { op: "result" }>;

/** A request id and the promise its `result` settles. */
export interface OpenRequest {
  /** The id the request carries on the wire. */
  readonly id: number;
  /** Fulfils with the result's value, or rejects on a gateway error, a timeout or `rejectAll`. */
  readonly promise: Promise<unknown>;
}

interface Waiter {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

/** Requests awaiting a `result`, matched by `id`; each rejects if its result does not arrive in time. */
export class PendingRequests {
  readonly #timeoutMs: number;
  readonly #waiters = new Map<number, Waiter>();
  #nextId = 1;

  constructor(timeoutMs: number) {
    this.#timeoutMs = timeoutMs;
  }

  /** Requests still awaiting a result. */
  get size(): number {
    return this.#waiters.size;
  }

  /** Opens a request under a fresh id and starts its timeout. */
  open(): OpenRequest {
    const id = this.#nextId;
    this.#nextId += 1;

    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    const timer = setTimeout(() => {
      this.#waiters.delete(id);
      reject(new Error(`Request ${String(id)} got no result within ${String(this.#timeoutMs)} ms.`));
    }, this.#timeoutMs);
    this.#waiters.set(id, { resolve, reject, timer });
    return { id, promise };
  }

  /** Settles the request `result` answers; false when no open request has its id. */
  settle(result: ResultMessage): boolean {
    const waiter = this.#take(result.id);
    if (waiter === undefined) {
      return false;
    }

    if (result.error === undefined) {
      waiter.resolve(result.value);
    } else {
      waiter.reject(new Error(result.error));
    }
    return true;
  }

  /** Rejects every open request with `error`. */
  rejectAll(error: Error): void {
    for (const id of [...this.#waiters.keys()]) {
      this.#take(id)?.reject(error);
    }
  }

  #take(id: number): Waiter | undefined {
    const waiter = this.#waiters.get(id);
    if (waiter === undefined) {
      return undefined;
    }

    clearTimeout(waiter.timer);
    this.#waiters.delete(id);
    return waiter;
  }
}
