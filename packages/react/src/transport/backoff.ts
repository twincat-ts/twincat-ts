/** Tuning for a `Backoff` schedule; every field has a default. */
export interface BackoffOptions {
  /** Delay before the first reconnect attempt, in milliseconds. */
  initialMs?: number;
  /** Ceiling the delay grows to and stays at, in milliseconds. */
  maxMs?: number;
  /** Multiplier applied to the delay after each attempt. */
  factor?: number;
}

/** The reconnect delay schedule: grows by `factor` per attempt up to `maxMs`, and restarts after a good connection. */
export class Backoff {
  readonly #initialMs: number;
  readonly #maxMs: number;
  readonly #factor: number;
  #attempt = 0;

  constructor({ initialMs = 250, maxMs = 10_000, factor = 2 }: BackoffOptions = {}) {
    this.#initialMs = initialMs;
    this.#maxMs = maxMs;
    this.#factor = factor;
  }

  /** Attempts made since the last `reset`. */
  get attempt(): number {
    return this.#attempt;
  }

  /** The delay before the next attempt, in milliseconds; each call counts as one attempt. */
  next(): number {
    const delay = this.#initialMs * this.#factor ** this.#attempt;
    this.#attempt += 1;
    return Math.min(delay, this.#maxMs);
  }

  /** Starts the schedule over from `initialMs`. */
  reset(): void {
    this.#attempt = 0;
  }
}
