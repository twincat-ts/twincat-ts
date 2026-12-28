import { ChangeListeners } from "./change-listeners.ts";
import type { NodeUpdate } from "./live-node.ts";
import type { Observe } from "./observe.ts";
import { sameValue } from "./same-value.ts";
import { WriteStatus } from "./write-status.ts";

/** [ms] How long a write is in flight before a view shows it. */
export const SLOW_AFTER_MS = 500;

/** The part of a node a write needs: its path, its value and updates, and `set`. */
export interface WritableNode<T> {
  /** The symbol path, in the PLC's declared casing. */
  readonly path: string;
  /** The latest update, or `undefined` before a value arrives; observing it subscribes the path. */
  readonly lastUpdate: NodeUpdate | undefined;
  /** The latest value, which tells a write that changes nothing from one the PLC ignored. */
  readonly value?: T | undefined;
  /** Whether the PLC already holds `value`; compares it to `this.value` by default. */
  holds?(value: T): boolean;
  set(value: T): Promise<void>;
}

/** How a timed write ended. */
export const WriteOutcome = {
  /** A notification of the path arrived in time. */
  confirmed: "confirmed",
  /** No notification arrived in time, as when the PLC program overwrites the value. */
  unconfirmed: "unconfirmed",
  /** The timing stopped, as when the write failed or a newer write replaced it. */
  cancelled: "cancelled",
} as const;

/** One of the `WriteOutcome` values. */
export type WriteOutcome = (typeof WriteOutcome)[keyof typeof WriteOutcome];

/** One write being timed. */
export interface TimedWrite {
  /** Marks the write's `set` as resolved, which starts the wait for its notification. */
  markSent(): void;
  /** Stops timing, for a write that failed. */
  cancel(): void;
  /** Resolves once, with how the write ended. */
  readonly result: Promise<{ readonly outcome: WriteOutcome }>;
}

/** Times writes from `set` to the path's next update. */
export interface WriteTimer {
  /** Starts timing a write to `node`; called right before `node.set()`. */
  time(node: Pick<WritableNode<unknown>, "path" | "lastUpdate">): TimedWrite;
}

/** What a `WriteModel` takes from its app. */
export interface WriteModelOptions {
  /** Keeps the node's path subscribed while `watch` holds it. */
  readonly observe: Observe;
  /** How long the timer waits for a notification before a write counts as unconfirmed. */
  readonly unconfirmedAfterMs: number;
}

/** Why a write was refused before it was sent. */
const notReadyMessage = "the row has no live value yet, so nothing was sent.";

/** One row's writes: sends them through `set`, times them, and keeps the latest result. */
export class WriteModel<T> {
  /** The latest write's state, replaced on every change. */
  status: WriteStatus<T> = WriteStatus.idle;
  readonly #node: WritableNode<T>;
  readonly #timer: WriteTimer;
  readonly #options: WriteModelOptions;
  readonly #listeners = new ChangeListeners();
  #watchers = 0;
  #sequence = 0;

  constructor(node: WritableNode<T>, timer: WriteTimer, options: WriteModelOptions) {
    this.#node = node;
    this.#timer = timer;
    this.#options = options;
  }

  /** Keeps the path subscribed until the returned call, so a timed write never confirms on a catch-up value. */
  watch(): () => void {
    this.#watchers += 1;
    const stop = this.#options.observe(
      () => this.#node.lastUpdate,
      () => undefined,
    );

    return () => {
      stop();
      this.#watchers -= 1;
    };
  }

  /** Whether a write would be timed correctly: the path is watched and a value arrived since the last subscribe. */
  get ready(): boolean {
    return this.#watchers > 0 && this.#node.lastUpdate?.current === true;
  }

  /** Writes `value`, timed from `set` to the next update unless the PLC already holds it; never rejects, and reports failures in `status`. */
  readonly write = async (value: T): Promise<void> => {
    if (!this.ready) {
      this.#show(WriteStatus.failed(notReadyMessage));
      return;
    }

    this.#sequence += 1;
    const sequence = this.#sequence;
    const unchanged = this.#node.holds?.(value) ?? sameValue(this.#node.value, value);
    this.#show(WriteStatus.writing);
    const slow = setTimeout(() => {
      this.#settle(sequence, WriteStatus.slow(value));
    }, SLOW_AFTER_MS);

    const trip = this.#timer.time(this.#node);
    try {
      await this.#node.set(value);
    } catch (error) {
      trip.cancel();
      this.#settle(sequence, WriteStatus.failed(describe(error)));
      return;
    } finally {
      clearTimeout(slow);
    }

    this.#settle(sequence, WriteStatus.idle);
    if (unchanged) {
      // The PLC notifies on change only, so no update would ever end the timing.
      trip.cancel();
      return;
    }

    trip.markSent();
    const result = await trip.result;
    if (result.outcome === WriteOutcome.unconfirmed) {
      this.#settle(sequence, WriteStatus.unconfirmed(this.#options.unconfirmedAfterMs));
    }
  };

  /** Clears the failure or unconfirmed note under the row. */
  readonly dismiss = (): void => {
    if (!this.status.dismissible) {
      return;
    }

    this.#show(WriteStatus.idle);
  };

  /** Calls `onChange` on each new status; returns the unsubscribe call. */
  readonly subscribe = (onChange: () => void): (() => void) => this.#listeners.add(onChange);

  /** The current status, as a view's store subscription reads it. */
  readonly readStatus = (): WriteStatus<T> => this.status;

  /** Shows `status` only while `sequence` is still the latest write. */
  #settle(sequence: number, status: WriteStatus<T>): void {
    if (sequence !== this.#sequence) {
      return;
    }

    this.#show(status);
  }

  #show(status: WriteStatus<T>): void {
    if (status === this.status) {
      return;
    }

    this.status = status;
    this.#listeners.notify();
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
