/** Runs async calls with at most `limit` in flight at once, starting the queued ones first in, first out. */
export class RequestLimiter {
  /** Most calls in flight at once. */
  readonly limit: number;
  /** Starts each waiting call, oldest first. */
  readonly #queue: (() => void)[] = [];
  readonly #idleWaiters: (() => void)[] = [];
  #inFlight = 0;

  constructor(limit: number) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError(`A request limit is a positive whole number, not ${String(limit)}.`);
    }

    this.limit = limit;
  }

  /** Calls started and not yet settled. */
  get inFlight(): number {
    return this.#inFlight;
  }

  /** Calls waiting for a slot. */
  get queued(): number {
    return this.#queue.length;
  }

  /** Settles as `call` does; `call` starts at once when a slot is free and otherwise waits its turn. */
  run<T>(call: () => Promise<T>): Promise<T> {
    if (this.#inFlight < this.limit) {
      this.#inFlight += 1;
      return this.#settle(call);
    }

    const turn = new Promise<void>((resolve) => {
      this.#queue.push(resolve);
    });
    return turn.then(() => this.#settle(call));
  }

  /** Resolves once no call is in flight or queued. */
  idle(): Promise<void> {
    if (this.#inFlight === 0) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      this.#idleWaiters.push(resolve);
    });
  }

  async #settle<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } finally {
      this.#release();
    }
  }

  /** Hands the settled call's slot to the oldest waiting call, or frees it when none waits. */
  #release(): void {
    const next = this.#queue.shift();
    if (next !== undefined) {
      next();
      return;
    }

    this.#inFlight -= 1;
    if (this.#inFlight === 0) {
      for (const resolve of this.#idleWaiters.splice(0)) {
        resolve();
      }
    }
  }
}
