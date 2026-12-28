import { RowState } from "./row-state.ts";
import type { RowStatus } from "./row-status.ts";

/** A row's value together with its status, as `useLiveValue` returns it. */
export class LiveReading<T> {
  /** The latest value the node holds, whatever its state; views show `shown` instead. */
  readonly value: T | undefined;
  readonly status: RowStatus;

  constructor(value: T | undefined, status: RowStatus) {
    this.value = value;
    this.status = status;
  }

  get state(): RowState {
    return this.status.state;
  }

  /** The value a view may show: the held value while Live or Stale, `undefined` while Waiting or Mismatch. */
  get shown(): T | undefined {
    const showsValue = this.state === RowState.live || this.state === RowState.stale;
    return showsValue ? this.value : undefined;
  }

  /** Why writes are off, or `undefined` while they are allowed. */
  get disabledReason(): string | undefined {
    return this.status.disabledReason;
  }
}
