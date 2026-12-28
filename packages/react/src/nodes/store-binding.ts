import { action, makeObservable, observableRef } from "mobx";

import type { PlcStore } from "../store/plc-store.ts";

/** The `PlcStore` a node tree reads from, bound after the tree is built; observing it re-runs once a store arrives. */
export class StoreBinding {
  private current: PlcStore | undefined = undefined;

  constructor() {
    makeObservable<StoreBinding, "current">(this, {
      current: observableRef,
      bind: action,
    });
  }

  /** The bound store, or `undefined` before `bind`. */
  get store(): PlcStore | undefined {
    return this.current;
  }

  /** Points the tree at `store`, replacing any store bound before. */
  bind(store: PlcStore): void {
    this.current = store;
  }

  /** The bound store; throws when none is bound, naming the `operation` on `path` that needed it. */
  require(operation: string, path: string): PlcStore {
    if (this.current === undefined) {
      throw new Error(`Cannot ${operation} ${path}: no PlcStore is bound to this tree yet.`);
    }

    return this.current;
  }
}
