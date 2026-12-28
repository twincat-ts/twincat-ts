import type { NodeMeta } from "@twincat-ts/protocol";

import type { LiveNode, NodeUpdate, PathUnreadable } from "../shared/live-node.ts";

/** A test node whose values, freshness, mismatch flag and unreadable answer the test sets by hand. */
export class FakeLiveNode<T> implements LiveNode<T> {
  readonly path: string;
  readonly meta: NodeMeta;
  /** The values passed to `set`, oldest first. */
  readonly writes: T[] = [];
  /** The error `set` calls made from now on reject with, or `undefined` to resolve. */
  failWith: Error | undefined = undefined;
  /** [ms] How long `set` calls made from now on take to settle, on the timer clock. */
  writeDelayMs = 0;
  mismatched = false;
  unreadable: PathUnreadable | undefined = undefined;
  value: T | undefined = undefined;
  lastUpdate: NodeUpdate | undefined = undefined;

  constructor(path: string, typeName = "INT") {
    this.path = path;
    this.meta = { comment: undefined, attributes: {}, type: { name: typeName, comment: undefined, attributes: {} } };
  }

  /** The current value; the fake does not re-render a view. */
  use(): T | undefined {
    return this.value;
  }

  async set(value: T): Promise<void> {
    const failure = this.failWith;
    const delayMs = this.writeDelayMs;
    this.writes.push(value);
    await (delayMs > 0 ? new Promise((resolve) => setTimeout(resolve, delayMs)) : Promise.resolve());
    if (failure !== undefined) {
      throw failure;
    }
  }

  /** Delivers `value` at `at`, as a notification since the last subscribe would; it clears `unreadable`. */
  deliver(value: T, at: number): void {
    this.deliverRead(value, at);
    this.unreadable = undefined;
  }

  /** Delivers `value` at `at`, as a catch-up read since the last subscribe would; it leaves `unreadable`. */
  deliverRead(value: T, at: number): void {
    this.value = value;
    this.lastUpdate = { at, current: true };
  }

  /** Keeps the value but marks it as from before the last (re)subscribe, as a reconnect does. */
  resubscribe(): void {
    if (this.lastUpdate === undefined) {
      return;
    }

    this.lastUpdate = { at: this.lastUpdate.at, current: false };
  }

  /** Sets whether the gateway reports the path as mismatched. */
  setMismatched(mismatched: boolean): void {
    this.mismatched = mismatched;
  }

  /** Sets the gateway's answer to the path's subscribe; `undefined` clears it, as a `readable`, a new `hello` or release does. */
  setUnreadable(unreadable: PathUnreadable | undefined): void {
    this.unreadable = unreadable;
  }
}
