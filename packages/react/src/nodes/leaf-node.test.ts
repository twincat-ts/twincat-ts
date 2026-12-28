import { describe, expect, it } from "vitest";

import { boundTree, observeValue } from "../../test/fixtures/bound-tree.ts";

describe("LeafNode", () => {
  it("carries its path and the member and type metadata", () => {
    const { plc } = boundTree();

    expect(plc.MAIN.speed.path).toBe("MAIN.speed");
    expect(plc.MAIN.speed.meta).toEqual({
      comment: "Conveyor speed setpoint",
      attributes: { unit: "mm/s", hmiEditable: true },
      type: { name: "LREAL", comment: undefined, attributes: {} },
    });
  });

  it("writes through without changing its value until the gateway reports it back", async () => {
    const { plc, transport } = boundTree();
    const stop = observeValue(plc.MAIN.speed);

    const writing = plc.MAIN.speed.set(42);
    const write = transport.takeWrite("MAIN.speed");
    expect(write.value).toBe(42);
    expect(plc.MAIN.speed.value).toBeUndefined();

    write.resolve();
    await writing;
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 42 }] });
    expect(plc.MAIN.speed.value).toBe(42);

    stop();
  });

  it("rejects a write the gateway refuses", async () => {
    const { plc, transport } = boundTree();

    const writing = plc.GVL.cycles.set(1);
    transport.takeWrite("GVL.cycles").reject(new Error("Write denied."));

    await expect(writing).rejects.toThrow("Write denied.");
  });

  it("reads its value once", async () => {
    const { plc, transport } = boundTree();

    const reading = plc.MAIN.motor.ready.read();
    transport.takeRead("MAIN.motor.ready").resolve(true);

    await expect(reading).resolves.toBe(true);
  });
});
