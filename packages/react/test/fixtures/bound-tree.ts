import { autorun } from "mobx";

import { bindStore, createRoot } from "../../src/nodes/create-root.ts";
import { PlcStore } from "../../src/store/plc-store.ts";
import { FakeTransport } from "../../src/transport/fake-transport.ts";
import { descriptor, type FixtureTree } from "./descriptor.ts";

/** The fixture tree bound to a store over a fake transport. */
export interface BoundTree {
  readonly plc: FixtureTree;
  readonly transport: FakeTransport;
  readonly store: PlcStore;
}

/** A fresh fixture tree, bound to a new store over a new `FakeTransport`. */
export function boundTree(): BoundTree {
  const plc = createRoot<FixtureTree>(descriptor);
  const transport = new FakeTransport();
  const store = new PlcStore(transport);
  bindStore(plc, store);
  return { plc, transport, store };
}

/** Observes `node.value` until the returned function is called, as a component would. */
export function observeValue(node: { readonly value: unknown }): () => void {
  return autorun(() => node.value);
}

/** Lets the store flush the subscriptions batched in this tick. */
export async function nextTick(): Promise<void> {
  await Promise.resolve();
}
