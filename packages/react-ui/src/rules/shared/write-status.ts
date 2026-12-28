/** Where a row's latest write stands. */
export const WritePhase = {
  /** No write in flight and nothing to report. */
  idle: "idle",
  /** A write was sent and its result has not returned, too recently to show. */
  writing: "writing",
  /** A write has waited for its result long enough to show it. */
  slow: "slow",
  /** The gateway or ADS rejected the write, or it was never sent. */
  failed: "failed",
  /** The write was accepted but no change was notified in time. */
  unconfirmed: "unconfirmed",
} as const;

/** One of the `WritePhase` values. */
export type WritePhase = (typeof WritePhase)[keyof typeof WritePhase];

/** A row's write state at one moment: its phase, the target in flight, and the failure message. */
export class WriteStatus<T> {
  /** Nothing in flight and nothing to report. */
  static readonly idle = new WriteStatus<never>(WritePhase.idle, undefined, undefined);
  /** A write just sent, which views don't show, so a fast one never flickers. */
  static readonly writing = new WriteStatus<never>(WritePhase.writing, undefined, undefined);
  readonly phase: WritePhase;
  /** The value being written, while `slow`. */
  readonly target: T | undefined;
  /** What went wrong while `failed`, or the whole note while `unconfirmed`. */
  readonly message: string | undefined;

  constructor(phase: WritePhase, target: T | undefined, message: string | undefined) {
    this.phase = phase;
    this.target = target;
    this.message = message;
  }

  /** A write of `target` in flight for long enough to show. */
  static slow<T>(target: T): WriteStatus<T> {
    return new WriteStatus(WritePhase.slow, target, undefined);
  }

  /** A write that failed with `message`. */
  static failed(message: string): WriteStatus<never> {
    return new WriteStatus<never>(WritePhase.failed, undefined, message);
  }

  /** A write of a different value that the PLC accepted without the value changing within `waitedMs`. */
  static unconfirmed(waitedMs: number): WriteStatus<never> {
    const note = `The PLC accepted the write, but the value didn't change within ${String(waitedMs / 1000)} s. The PLC program may be overwriting it.`;
    return new WriteStatus<never>(WritePhase.unconfirmed, undefined, note);
  }

  /** Whether a write is in flight, shown or not. */
  get isWriting(): boolean {
    return this.phase === WritePhase.writing || this.isSlow;
  }

  /** Whether a write has been in flight long enough for a view to show it. */
  get isSlow(): boolean {
    return this.phase === WritePhase.slow;
  }

  /** The inline line under the row, such as `Failed: …`, or `undefined` when there is none. */
  get feedback(): string | undefined {
    switch (this.phase) {
      case WritePhase.failed:
        return `Failed: ${this.message ?? "unknown error"}`;
      case WritePhase.unconfirmed:
        return this.message;
      case WritePhase.idle:
      case WritePhase.writing:
      case WritePhase.slow:
        return undefined;
    }
  }

  /** Whether the row shows a line that can be dismissed. */
  get dismissible(): boolean {
    return this.feedback !== undefined;
  }
}
