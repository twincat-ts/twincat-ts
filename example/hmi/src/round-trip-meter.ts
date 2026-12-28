import { makeObservable, observableRef, reaction, runInAction } from "mobx";

/** [ms] The p95 the readout compares against. */
export const TARGET_MS = 150;

/** [ms] How long a write waits, after its `set()` resolves, for its first notification before it counts as unconfirmed. */
export const UNCONFIRMED_AFTER_MS = 1000;

/** Completed writes the statistics cover, newest kept. */
export const SAMPLE_WINDOW = 50;

/** A node whose updates the meter watches, such as a node of the generated tree. */
export interface TimedNode {
  /** The symbol path, such as `MAIN.ints.s8`. */
  readonly path: string;
  /** When the latest value arrived (`at`, ms since the epoch); observing it subscribes the path. */
  readonly lastUpdate: { readonly at: number } | undefined;
}

/** How a timed write ended. */
export const RoundTripOutcome = {
  /** A notification of the path arrived in time. */
  confirmed: "confirmed",
  /** No notification arrived within `UNCONFIRMED_AFTER_MS` of `set()` resolving, as when the value was already equal. */
  unconfirmed: "unconfirmed",
  /** The caller stopped timing it, as when the write failed or a newer write replaced it. */
  cancelled: "cancelled",
} as const;

/** One of the `RoundTripOutcome` values. */
export type RoundTripOutcome = (typeof RoundTripOutcome)[keyof typeof RoundTripOutcome];

/** A timed write's outcome, with its round-trip time when confirmed. */
export type RoundTripResult =
  | { readonly outcome: typeof RoundTripOutcome.confirmed; readonly ms: number }
  | { readonly outcome: typeof RoundTripOutcome.unconfirmed }
  | { readonly outcome: typeof RoundTripOutcome.cancelled };

/** One write being timed: its path, its start, and the outcome it ends with. */
export class RoundTrip {
  /** The path written. */
  readonly path: string;
  /** [ms] When the write started, on the meter's clock. */
  readonly startedAt: number;
  /** Resolves once, with how the write ended. */
  readonly result: Promise<RoundTripResult>;
  readonly #resolve: (result: RoundTripResult) => void;
  readonly #onSent: () => void;
  #sent = false;
  #ended = false;

  /**
   * @param path The path written.
   * @param startedAt [ms] When the write started, on the meter's clock.
   * @param onSent Called once when `set()` resolves on a write still being timed.
   */
  constructor(path: string, startedAt: number, onSent: () => void = () => undefined) {
    const { promise, resolve } = Promise.withResolvers<RoundTripResult>();
    this.path = path;
    this.startedAt = startedAt;
    this.result = promise;
    this.#resolve = resolve;
    this.#onSent = onSent;
  }

  /** Marks the write's `set()` as resolved, which starts the wait for its notification; a no-op once ended. */
  markSent(): void {
    if (this.#sent || this.#ended) {
      return;
    }

    this.#sent = true;
    this.#onSent();
  }

  /** Stops timing without a sample, for a write that failed. */
  cancel(): void {
    this.end({ outcome: RoundTripOutcome.cancelled });
  }

  /** Ends the write with `result`; false when it had already ended. */
  end(result: RoundTripResult): boolean {
    if (this.#ended) {
      return false;
    }

    this.#ended = true;
    this.#resolve(result);
    return true;
  }
}

/** The readout's figures at one moment: the sample window, the unconfirmed count, and their text. */
export class RoundTripReport {
  /** The report before any write. */
  static readonly empty = new RoundTripReport([], 0);
  /** [ms] Round-trip times of the last `SAMPLE_WINDOW` confirmed writes, oldest first. */
  readonly samples: readonly number[];
  /** Writes this page session that saw no notification in time. */
  readonly unconfirmed: number;

  constructor(samples: readonly number[], unconfirmed: number) {
    this.samples = samples;
    this.unconfirmed = unconfirmed;
  }

  /** [ms] The latest round-trip time, or `undefined` before the first. */
  get last(): number | undefined {
    return this.samples.at(-1);
  }

  /** [ms] Median round-trip time of the window, or `undefined` when it is empty. */
  get p50(): number | undefined {
    return percentile(this.samples, 50);
  }

  /** [ms] 95th-percentile round-trip time of the window, or `undefined` when it is empty. */
  get p95(): number | undefined {
    return percentile(this.samples, 95);
  }

  /** Whether p95 is under `TARGET_MS`, or `undefined` when the window is empty. */
  get withinTarget(): boolean | undefined {
    const p95 = this.p95;
    return p95 === undefined ? undefined : p95 < TARGET_MS;
  }

  /** The figures line, such as `last 23 ms · p50 21 · p95 31`. */
  get figures(): string {
    const { last, p50, p95 } = this;
    if (last === undefined || p50 === undefined || p95 === undefined) {
      return this.unconfirmed === 0 ? "no writes yet" : "no confirmed writes yet";
    }

    return `last ${formatMs(last)} ms · p50 ${formatMs(p50)} · p95 ${formatMs(p95)}`;
  }

  /** The context line, such as `Target < 150 ms · n = 14 · ✓ within · 2 unconfirmed`. */
  get context(): string {
    const parts = [`Target < ${String(TARGET_MS)} ms`];
    if (this.samples.length > 0) {
      parts.push(`n = ${String(this.samples.length)}`);
      parts.push(this.withinTarget === true ? "✓ within" : "✗ over");
    }

    if (this.unconfirmed > 0) {
      parts.push(`${String(this.unconfirmed)} unconfirmed`);
    }

    return parts.join(" · ");
  }

  /** This report with `ms` added to the window, dropping the oldest sample past `SAMPLE_WINDOW`. */
  withSample(ms: number): RoundTripReport {
    const samples = [...this.samples, ms].slice(-SAMPLE_WINDOW);
    return new RoundTripReport(samples, this.unconfirmed);
  }

  /** This report with one more unconfirmed write. */
  withUnconfirmed(): RoundTripReport {
    return new RoundTripReport(this.samples, this.unconfirmed + 1);
  }
}

/** Clock and timeout a `RoundTripMeter` uses. */
export interface RoundTripMeterOptions {
  /** [ms] The current time; `performance.now()` by default. */
  readonly now?: () => number;
  /** How long a write waits for its notification; `UNCONFIRMED_AFTER_MS` by default. */
  readonly timeoutMs?: number;
}

/** Times the page's writes from `.set()` to the first store update of the path, and reports the statistics. */
export class RoundTripMeter {
  /** The current figures; observable, and replaced on every change. */
  report: RoundTripReport = RoundTripReport.empty;
  readonly #now: () => number;
  readonly #timeoutMs: number;
  readonly #pending = new Map<string, RoundTrip>();

  constructor(options: RoundTripMeterOptions = {}) {
    this.#now = options.now ?? (() => performance.now());
    this.#timeoutMs = options.timeoutMs ?? UNCONFIRMED_AFTER_MS;
    makeObservable(this, { report: observableRef });
  }

  /** Starts timing a write to `node`; call it right before `node.set()`, then `markSent()` when it resolves or `cancel()` when it fails. */
  time(node: TimedNode): RoundTrip {
    this.#pending.get(node.path)?.cancel();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const trip = new RoundTrip(node.path, this.#now(), () => {
      timer = setTimeout(() => {
        this.#expire(trip);
      }, this.#timeoutMs);
    });
    this.#pending.set(node.path, trip);

    const stopWatching = reaction(
      () => node.lastUpdate?.at,
      () => {
        this.#confirm(trip);
      },
    );

    void trip.result.then(() => {
      stopWatching();
      clearTimeout(timer);
      if (this.#pending.get(trip.path) === trip) {
        this.#pending.delete(trip.path);
      }
    });
    return trip;
  }

  /** Re-renders a React view on each new report; returns the unsubscribe call `useSyncExternalStore` expects. */
  readonly subscribe = (onChange: () => void): (() => void) =>
    reaction(
      () => this.report,
      () => {
        onChange();
      },
    );

  /** The current report, as `useSyncExternalStore` reads it. */
  readonly readReport = (): RoundTripReport => this.report;

  #confirm(trip: RoundTrip): void {
    const ms = this.#now() - trip.startedAt;
    if (!trip.end({ outcome: RoundTripOutcome.confirmed, ms })) {
      return;
    }

    runInAction(() => {
      this.report = this.report.withSample(ms);
    });
  }

  #expire(trip: RoundTrip): void {
    if (!trip.end({ outcome: RoundTripOutcome.unconfirmed })) {
      return;
    }

    runInAction(() => {
      this.report = this.report.withUnconfirmed();
    });
  }
}

/** The nearest-rank `rank`th percentile of `samples`, or `undefined` when there are none. */
function percentile(samples: readonly number[], rank: number): number | undefined {
  const sorted = samples.toSorted((a, b) => a - b);
  const index = Math.ceil((rank / 100) * sorted.length) - 1;
  return sorted[Math.max(index, 0)];
}

function formatMs(ms: number): string {
  return String(Math.round(ms));
}
