import { PlcArray } from "@twincat-ts/protocol";
import { describe, expect, it } from "vitest";

import { boundTree, nextTick, observeValue } from "../../test/fixtures/bound-tree.ts";
import { ArrayNode } from "./array-node.ts";

describe("ArrayNode", () => {
  it("names element paths with the PLC's own indices", () => {
    const { plc } = boundTree();

    expect(plc.MAIN.temperatures).toBeInstanceOf(ArrayNode);
    expect(plc.MAIN.temperatures.at(0).path).toBe("MAIN.temperatures[0]");
    expect(plc.MAIN.stations.at(5).path).toBe("MAIN.stations[5]");
    expect(plc.MAIN.grid.at(2, 1).count.path).toBe("MAIN.grid[2,1].count");
  });

  it("builds each element node on first access, keeps it, and sends nothing", async () => {
    const { plc, transport } = boundTree();

    const element = plc.MAIN.grid.at(1, 2);
    await nextTick();

    expect(plc.MAIN.grid.at(1, 2)).toBe(element);
    expect(transport.takeSent()).toEqual([]);
  });

  it("throws RangeError for indices outside the bounds or of the wrong count", () => {
    const { plc } = boundTree();

    expect(() => plc.MAIN.stations.at(4)).toThrow(RangeError);
    expect(() => plc.MAIN.stations.at(8)).toThrow(RangeError);
    expect(() => plc.MAIN.grid.at(0, 0)).toThrow("[0,0] is outside the bounds of MAIN.grid.");
    expect(() => plc.MAIN.grid.at(1)).toThrow("MAIN.grid expects 2 indices, got 1.");
  });

  it("keeps a 0-based array as a plain array", () => {
    const { plc, transport } = boundTree();
    const stop = observeValue(plc.MAIN.temperatures);

    transport.emit({ op: "values", updates: [{ path: "MAIN.temperatures", seq: 1, value: [20, 21, 22] }] });

    expect(plc.MAIN.temperatures.value).toEqual([20, 21, 22]);
    stop();
  });

  it("wraps a non-zero-based array in a PlcArray indexed by PLC indices", () => {
    const { plc, transport } = boundTree();
    const stop = observeValue(plc.MAIN.stations);

    transport.emit({ op: "values", updates: [{ path: "MAIN.stations", seq: 1, value: [10, 11, 12] }] });
    const stations = plc.MAIN.stations.value;

    expect(stations).toBeInstanceOf(PlcArray);
    expect(stations?.at(5)).toBe(10);
    expect(stations?.at(7)).toBe(12);
    expect(stations?.at(4)).toBeUndefined();
    stop();
  });

  it("flattens a 2-D value into a row-major PlcArray", () => {
    const { plc, transport } = boundTree();
    const stop = observeValue(plc.MAIN.grid);
    const rows = [
      [{ count: 1 }, { count: 2 }, { count: 3 }],
      [{ count: 4 }, { count: 5 }, { count: 6 }],
    ];

    transport.emit({ op: "values", updates: [{ path: "MAIN.grid", seq: 1, value: rows }] });
    const grid = plc.MAIN.grid.value;

    expect(grid?.length).toBe(6);
    expect(grid?.at(1, 0)).toEqual({ count: 1 });
    expect(grid?.at(2, 2)).toEqual({ count: 6 });
    stop();
  });

  it("writes a PlcArray as the plain array the wire carries", async () => {
    const { plc, transport } = boundTree();

    const writing = plc.MAIN.stations.set(new PlcArray([{ lower: 5, upper: 7 }], [1, 2, 3]));
    const write = transport.takeWrite("MAIN.stations");
    write.resolve();
    await writing;

    expect(write.value).toEqual([1, 2, 3]);
  });

  it("writes and reads a single element by its PLC path", async () => {
    const { plc, transport } = boundTree();

    const writing = plc.MAIN.grid.at(2, 0).count.set(9);
    const write = transport.takeWrite("MAIN.grid[2,0].count");
    write.resolve();
    await writing;
    expect(write.value).toBe(9);

    const reading = plc.MAIN.stations.at(6).read();
    transport.takeRead("MAIN.stations[6]").resolve(11);
    await expect(reading).resolves.toBe(11);
  });
});
