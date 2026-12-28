import { Backoff } from "./backoff.ts";

/** The `seq` of a value this client read itself; it ranks below every live update the gateway stamps, which tells the two apart. */
export const catchUpSeq = 0;

/** [ms] Wait before a failed read is made again; it doubles with each failure up to `maxRetryMs`. */
const firstRetryMs = 1_000;

/** [ms] Longest wait between two tries of one read. */
const maxRetryMs = 30_000;

/** What `CatchUpReads` reads with and hands each answer to. */
export interface CatchUpReadsOptions {
  /** Reads a path once; rejects when the gateway refuses or does not answer. */
  readonly read: (path: string) => Promise<unknown>;
  /** Takes the answer of a path's latest read. */
  readonly deliver: (path: string, value: unknown) => void;
}

/** One path's latest read; an earlier one still in flight predates it, so its answer is dropped. */
class CatchUp {
  /** Whether a rejected read is made again. */
  retries: boolean;
  /** Set while the read waits to be made again. */
  timer: ReturnType<typeof setTimeout> | undefined;
  readonly backoff = new Backoff({ initialMs: firstRetryMs, maxMs: maxRetryMs });

  constructor(retries: boolean) {
    this.retries = retries;
  }
}

/** The reads that bring a path up to date after its updates were interrupted, at most one current per path. */
export class CatchUpReads {
  readonly #options: CatchUpReadsOptions;
  readonly #current = new Map<string, CatchUp>();

  constructor(options: CatchUpReadsOptions) {
    this.#options = options;
  }

  /** Reads `path` once and drops the answer of any earlier read of it. */
  start(path: string): void {
    this.#begin(path, new CatchUp(false));
  }

  /** Reads `path`, and again after a wait when the read is rejected, until an answer or a live update arrives. */
  startRetrying(path: string): void {
    this.#begin(path, new CatchUp(true));
  }

  /** Stops trying again for `path`, whose live update leaves nothing to catch up on; a read in flight still answers. */
  settle(path: string): void {
    const catchUp = this.#current.get(path);
    if (catchUp === undefined) {
      return;
    }

    catchUp.retries = false;
    if (catchUp.timer !== undefined) {
      this.cancel(path);
    }
  }

  /** Drops the read of `path`, with the answer of one in flight. */
  cancel(path: string): void {
    clearTimeout(this.#current.get(path)?.timer);
    this.#current.delete(path);
  }

  /** Drops every read, as when the connection closes. */
  cancelAll(): void {
    for (const path of [...this.#current.keys()]) {
      this.cancel(path);
    }
  }

  #begin(path: string, catchUp: CatchUp): void {
    this.cancel(path);
    this.#current.set(path, catchUp);
    void this.#attempt(path, catchUp);
  }

  async #attempt(path: string, catchUp: CatchUp): Promise<void> {
    let value: unknown;
    try {
      value = await this.#options.read(path);
    } catch {
      this.#fail(path, catchUp);
      return;
    }

    if (this.#current.get(path) === catchUp) {
      this.#current.delete(path);
      this.#options.deliver(path, value);
    }
  }

  #fail(path: string, catchUp: CatchUp): void {
    if (this.#current.get(path) !== catchUp) {
      return;
    }

    if (!catchUp.retries) {
      this.#current.delete(path);
      return;
    }

    catchUp.timer = setTimeout(() => {
      catchUp.timer = undefined;
      void this.#attempt(path, catchUp);
    }, catchUp.backoff.next());
  }
}
