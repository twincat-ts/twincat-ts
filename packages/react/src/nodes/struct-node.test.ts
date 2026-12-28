import { PlcArray } from "@twincat-ts/protocol";
import { describe, expect, expectTypeOf, it } from "vitest";

import { boundTree, nextTick, observeValue } from "../../test/fixtures/bound-tree.ts";
import type { Main } from "../../test/fixtures/descriptor.ts";
import { createRoot } from "./create-root.ts";
import type { LeafNode } from "./leaf-node.ts";
import { StructNode } from "./struct-node.ts";

describe("StructNode", () => {
  it("builds each member node on first access and keeps it", () => {
    const { plc } = boundTree();
    const motor = plc.MAIN.motor;

    expect(motor).toBeInstanceOf(StructNode);
    expect(motor.drive).toBe(motor.drive);
    expect(motor.drive.velocity.path).toBe("MAIN.motor.drive.velocity");
  });

  it("sends nothing while the tree is walked", async () => {
    const { plc, transport } = boundTree();

    expect(plc.MAIN.motor.drive.velocity.meta.type.name).toBe("LREAL");
    expect(plc.MAIN.members).toHaveLength(5);
    await nextTick();

    expect(transport.takeSent()).toEqual([]);
  });

  it("lists its members in declaration order", () => {
    const { plc } = boundTree();

    const paths = plc.MAIN.members.map((member) => member.path);

    expect(paths).toEqual(["MAIN.speed", "MAIN.motor", "MAIN.temperatures", "MAIN.stations", "MAIN.grid"]);
  });

  it("returns a member by name, and throws for an unknown one", () => {
    const { plc } = boundTree();

    expect(plc.MAIN.member("motor")).toBe(plc.MAIN.motor);
    expect(() => plc.MAIN.member("missing" as "motor")).toThrow('No member named "missing".');
  });

  it("subscribes its own path and materializes nested arrays in its value", async () => {
    const { plc, transport } = boundTree();
    const stop = observeValue(plc.MAIN);
    await nextTick();
    expect(transport.takeSent()).toEqual([{ op: "subscribe", paths: ["MAIN"] }]);

    const grid = [[{ count: 1 }, { count: 2 }, { count: 3 }], [{ count: 4 }, { count: 5 }, { count: 6 }]];
    const motor = { ready: false, drive: { velocity: 0 } };
    const main = { speed: 1, motor, temperatures: [1, 2, 3], stations: [4, 5, 6], grid };
    transport.emit({ op: "values", updates: [{ path: "MAIN", seq: 1, value: main }] });
    const value = plc.MAIN.value;

    expect(value?.temperatures).toEqual([1, 2, 3]);
    expect(value?.stations.at(6)).toBe(5);
    expect(value?.grid.at(2, 0)).toEqual({ count: 4 });

    stop();
  });

  it("writes PlcArray members as nested plain arrays", async () => {
    const { plc, transport } = boundTree();

    const stations = new PlcArray([{ lower: 5, upper: 7 }], [1, 2, 3]);
    const setting = plc.MAIN.set({ ...emptyMain(), stations });
    const mainWrite = transport.takeWrite("MAIN");
    mainWrite.resolve();
    await setting;
    expect(mainWrite.value).toMatchObject({
      stations: [1, 2, 3],
      grid: [
        [{ count: 0 }, { count: 1 }, { count: 2 }],
        [{ count: 3 }, { count: 4 }, { count: 5 }],
      ],
    });
  });

  it("keeps node API over a shadowed member, which stays reachable through member", () => {
    const plc = createRoot<GaugeTree>(gaugeDescriptor);

    const shadowed = plc.GVL.member("value");

    expectTypeOf(shadowed).toEqualTypeOf<LeafNode<number>>();
    expectTypeOf(plc.GVL.value).toEqualTypeOf<Gauge | undefined>();
    expect(shadowed.path).toBe("GVL.value");
    expect(plc.GVL.value).toBeUndefined();
    expect(plc.GVL.member("count")).toBe(plc.GVL.count);
  });

  it("rejects a name that is neither a member nor a shadowed member", () => {
    const plc = createRoot<GaugeTree>(gaugeDescriptor);

    expect(() => {
      // @ts-expect-error: `Gauge` has no member named `missing`.
      plc.GVL.member("missing");
    }).toThrow('No member named "missing".');
  });
});

/** A struct whose `value` member the node API shadows. */
interface Gauge {
  readonly value: number;
  readonly count: number;
}

/** A tree with one `Gauge` namespace, its `value` member typed as shadowed. */
interface GaugeTree {
  readonly GVL: StructNode<Gauge, { count: LeafNode<number> }, { value: LeafNode<number> }>;
}

const intMeta = { comment: undefined, attributes: {}, type: { name: "INT", comment: undefined, attributes: {} } };
const gaugeMeta = { comment: undefined, attributes: {}, type: { name: "ST_Gauge", comment: undefined, attributes: {} } };

const gaugeDescriptor = {
  members: [
    {
      kind: "struct",
      segment: "GVL",
      meta: gaugeMeta,
      members: [
        { kind: "leaf", segment: "value", meta: intMeta },
        { kind: "leaf", segment: "count", meta: intMeta },
      ],
    },
  ],
} as const;

function emptyMain(): Main {
  const cells = Array.from({ length: 6 }, (_, count) => ({ count }));
  const gridBounds = [
    { lower: 1, upper: 2 },
    { lower: 0, upper: 2 },
  ];
  return {
    speed: 0,
    motor: { ready: false, drive: { velocity: 0 } },
    temperatures: [0, 0, 0],
    stations: new PlcArray([{ lower: 5, upper: 7 }], [0, 0, 0]),
    grid: new PlcArray(gridBounds, cells),
  };
}
