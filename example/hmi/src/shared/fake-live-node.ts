import type { NodeMeta } from "@twincat-ts/protocol";
import type { PathUnreadable } from "@twincat-ts/react";
import { makeObservable, observable, observableRef, onBecomeObserved, onBecomeUnobserved, runInAction } from "mobx";
import type { LiveNode, NodeUpdate } from "@twincat-ts/react-ui";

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
  /** Whether a reaction observes the node's updates, as a subscribed path would be. */
  observed = false;
  mismatched = false;
  unreadable: PathUnreadable | undefined = undefined;
  readonly #sample = observable.box<{ readonly value: T; readonly update: NodeUpdate } | undefined>(undefined, {
    deep: false,
  });

  constructor(path: string, typeName = "INT") {
    this.path = path;
    this.meta = { comment: undefined, attributes: {}, type: { name: typeName, comment: undefined, attributes: {} } };
    makeObservable(this, { mismatched: observable, unreadable: observableRef });
    onBecomeObserved(this.#sample, () => {
      this.observed = true;
    });
    onBecomeUnobserved(this.#sample, () => {
      this.observed = false;
    });
  }

  get value(): T | undefined {
    return this.#sample.get()?.value;
  }

  get lastUpdate(): NodeUpdate | undefined {
    return this.#sample.get()?.update;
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
    runInAction(() => {
      this.#sample.set({ value, update: { at, current: true } });
      this.unreadable = undefined;
    });
  }

  /** Delivers `value` at `at`, as a catch-up read since the last subscribe would; it leaves `unreadable`. */
  deliverRead(value: T, at: number): void {
    runInAction(() => {
      this.#sample.set({ value, update: { at, current: true } });
    });
  }

  /** Keeps the value but marks it as from before the last (re)subscribe, as a reconnect does. */
  resubscribe(): void {
    const sample = this.#sample.get();
    if (sample === undefined) {
      return;
    }

    runInAction(() => {
      this.#sample.set({ value: sample.value, update: { at: sample.update.at, current: false } });
    });
  }

  /** Sets whether the gateway reports the path as mismatched. */
  setMismatched(mismatched: boolean): void {
    runInAction(() => {
      this.mismatched = mismatched;
    });
  }

  /** Sets the gateway's answer to the path's subscribe; `undefined` clears it, as a `readable`, a new `hello` or release does. */
  setUnreadable(unreadable: PathUnreadable | undefined): void {
    runInAction(() => {
      this.unreadable = unreadable;
    });
  }
}
