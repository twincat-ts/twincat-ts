import { autorun } from "mobx";
import { describe, expect, it } from "vitest";

import { PlcStore } from "../store/plc-store.ts";
import { FakeTransport } from "../transport/fake-transport.ts";
import { StoreBinding } from "./store-binding.ts";

describe("StoreBinding", () => {
  it("throws a clear error when a store is required before one is bound", () => {
    const binding = new StoreBinding();

    expect(binding.store).toBeUndefined();
    const message = "Cannot write MAIN.x: no PlcStore is bound to this tree yet.";
    expect(() => binding.require("write", "MAIN.x")).toThrow(message);
  });

  it("returns the bound store and notifies its observers", () => {
    const binding = new StoreBinding();
    const store = new PlcStore(new FakeTransport());
    const seen: (PlcStore | undefined)[] = [];
    const stop = autorun(() => {
      seen.push(binding.store);
    });

    binding.bind(store);

    expect(seen).toEqual([undefined, store]);
    expect(binding.require("read", "MAIN.x")).toBe(store);
    stop();
  });
});
