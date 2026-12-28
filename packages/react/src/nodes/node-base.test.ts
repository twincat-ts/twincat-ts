import type { Attributes, GatewayMessage, NodeMeta } from "@twincat-ts/protocol";
import { autorun } from "mobx";
import { afterEach, describe, expect, it, vi } from "vitest";

import { boundTree, nextTick, observeValue } from "../../test/fixtures/bound-tree.ts";
import { descriptor, type FixtureTree } from "../../test/fixtures/descriptor.ts";
import { PlcStore } from "../store/plc-store.ts";
import { ConnectionState } from "../transport/connection-state.ts";
import { FakeTransport } from "../transport/fake-transport.ts";
import { catchUpSeq } from "../transport/catch-up-reads.ts";
import type { ArrayNode } from "./array-node.ts";
import { bindStore, createRoot, type RootDescriptor } from "./create-root.ts";
import type { LeafNode } from "./leaf-node.ts";
import { carriesAttribute } from "./node-base.ts";
import type { StructNode } from "./struct-node.ts";

const hello: GatewayMessage = { op: "hello", target: "local", symbolVersion: 2, typesHash: "" };

function observeLastUpdate(node: { readonly lastUpdate: unknown }): () => void {
  return autorun(() => node.lastUpdate);
}

function meta(typeName: string, attributes: Attributes = {}): NodeMeta {
  return { comment: undefined, attributes, type: { name: typeName, comment: undefined, attributes: {} } };
}

const marked: Attributes = { hmiReadOnly: true };

interface SlotMembers {
  readonly Low: LeafNode<number>;
  readonly High: LeafNode<number>;
}

interface UnitMembers {
  readonly Trim: LeafNode<number>;
  readonly Drive: StructNode<object, { readonly Speed: LeafNode<number> }>;
  readonly Temperatures: ArrayNode<readonly number[], LeafNode<number>>;
}

interface LineMembers {
  readonly Fixed: LeafNode<number>;
  readonly Free: LeafNode<number>;
  readonly parent: LeafNode<number>;
  readonly Unit: StructNode<object, UnitMembers>;
  readonly Slots: ArrayNode<readonly object[], StructNode<object, SlotMembers>>;
}

interface MarkTree {
  readonly Line: StructNode<object, LineMembers>;
}

/** A tree with marks at each depth, on real node classes. */
const markDescriptor: RootDescriptor = {
  members: [
    {
      kind: "struct",
      segment: "Line",
      meta: meta("ST_Line"),
      members: [
        { kind: "leaf", segment: "Fixed", meta: meta("INT", marked) },
        { kind: "leaf", segment: "Free", meta: meta("INT") },
        { kind: "leaf", segment: "parent", meta: meta("INT") },
        {
          kind: "struct",
          segment: "Unit",
          meta: meta("ST_Unit", marked),
          members: [
            { kind: "leaf", segment: "Trim", meta: meta("INT") },
            {
              kind: "struct",
              segment: "Drive",
              meta: meta("ST_Drive"),
              members: [{ kind: "leaf", segment: "Speed", meta: meta("LREAL") }],
            },
            {
              kind: "array",
              segment: "Temperatures",
              meta: meta("ARRAY [0..1] OF INT"),
              bounds: [{ lower: 0, upper: 1 }],
              element: { kind: "leaf", meta: meta("INT") },
            },
          ],
        },
        {
          kind: "array",
          segment: "Slots",
          meta: meta("ARRAY [1..2] OF ST_Slot"),
          bounds: [{ lower: 1, upper: 2 }],
          element: {
            kind: "struct",
            meta: meta("ST_Slot"),
            members: [
              { kind: "leaf", segment: "Low", meta: meta("INT", marked) },
              { kind: "leaf", segment: "High", meta: meta("INT") },
            ],
          },
        },
      ],
    },
  ],
};

describe("NodeBase", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("holds no value and rejects reads and writes before a store is bound", async () => {
    const plc = createRoot<FixtureTree>(descriptor);

    expect(plc.MAIN.speed.value).toBeUndefined();
    expect(plc.MAIN.speed.mismatched).toBe(false);
    await expect(plc.MAIN.speed.set(1)).rejects.toThrow("Cannot write MAIN.speed: no PlcStore is bound");
    await expect(plc.MAIN.speed.read()).rejects.toThrow("Cannot read MAIN.speed: no PlcStore is bound");
  });

  it("subscribes an observer that started before the store was bound", async () => {
    const plc = createRoot<FixtureTree>(descriptor);
    const transport = new FakeTransport();
    const stop = observeValue(plc.MAIN.speed);

    bindStore(plc, new PlcStore(transport));
    await nextTick();
    expect(transport.takeSent()).toEqual([{ op: "subscribe", paths: ["MAIN.speed"] }]);

    stop();
  });

  it("holds no value until the gateway sends one, then the latest", async () => {
    const { plc, transport } = boundTree();
    const stop = observeValue(plc.MAIN.speed);
    await nextTick();

    expect(transport.takeSent()).toEqual([{ op: "subscribe", paths: ["MAIN.speed"] }]);
    expect(plc.MAIN.speed.value).toBeUndefined();

    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 12.5 }] });
    expect(plc.MAIN.speed.value).toBe(12.5);

    stop();
  });

  it("returns the same value object until a new sample arrives", () => {
    const { plc, transport } = boundTree();
    const motor = plc.MAIN.motor;
    const stop = observeValue(motor);
    const sent = { ready: true, drive: { velocity: 3 } };

    transport.emit({ op: "values", updates: [{ path: "MAIN.motor", seq: 1, value: sent }] });
    const first = motor.value;
    expect(first).toEqual(sent);
    expect(motor.value).toBe(first);

    transport.emit({ op: "values", updates: [{ path: "MAIN.motor", seq: 2, value: sent }] });
    expect(motor.value).not.toBe(first);

    stop();
  });

  it("reports a mismatch on its own path or an enclosing one", () => {
    const { plc, transport } = boundTree();

    transport.emit({ op: "status", plc: "run", mismatched: ["MAIN.motor"] });
    expect(plc.MAIN.motor.mismatched).toBe(true);
    expect(plc.MAIN.motor.drive.velocity.mismatched).toBe(true);
    expect(plc.MAIN.mismatched).toBe(false);
    expect(plc.MAIN.speed.mismatched).toBe(false);

    transport.emit({ op: "status", plc: "run", mismatched: [] });
    expect(plc.MAIN.motor.drive.velocity.mismatched).toBe(false);
  });

  it("has no last update before a store is bound or a value arrives", () => {
    const unbound = createRoot<FixtureTree>(descriptor);
    expect(unbound.MAIN.speed.lastUpdate).toBeUndefined();

    const { plc } = boundTree();
    const stop = observeLastUpdate(plc.MAIN.speed);
    expect(plc.MAIN.speed.lastUpdate).toBeUndefined();

    stop();
  });

  it("subscribes its path when its last update is observed", async () => {
    const { plc, transport } = boundTree();

    const stop = observeLastUpdate(plc.MAIN.speed);
    await nextTick();
    expect(transport.takeSent()).toEqual([{ op: "subscribe", paths: ["MAIN.speed"] }]);

    stop();
  });

  it("advances its last update on an equal value but not on a stale seq", () => {
    vi.useFakeTimers({ now: 1_000 });
    const { plc, transport } = boundTree();
    const speed = plc.MAIN.speed;
    const stop = observeLastUpdate(speed);

    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 5, value: 2 }] });
    const first = speed.lastUpdate;
    expect(first).toEqual({ at: 1_000, current: true });
    expect(speed.lastUpdate).toBe(first);

    vi.setSystemTime(1_200);
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 6, value: 2 }] });
    expect(speed.lastUpdate).toEqual({ at: 1_200, current: true });

    vi.setSystemTime(1_400);
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 4, value: 3 }] });
    expect(speed.lastUpdate).toEqual({ at: 1_200, current: true });
    expect(speed.value).toBe(2);

    stop();
  });

  it("is not current after a reconnect until its catch-up value lands", () => {
    vi.useFakeTimers({ now: 1_000 });
    const { plc, transport } = boundTree();
    const speed = plc.MAIN.speed;
    const seen: unknown[] = [];
    const stop = autorun(() => {
      seen.push(speed.lastUpdate);
    });
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 9, value: 2 }] });

    vi.setSystemTime(2_000);
    transport.setState(ConnectionState.disconnected);
    transport.setState(ConnectionState.connecting);
    transport.emit(hello);
    expect(speed.lastUpdate).toEqual({ at: 1_000, current: false });
    expect(speed.value).toBe(2);

    vi.setSystemTime(2_100);
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: catchUpSeq, value: 2 }] });
    expect(speed.lastUpdate).toEqual({ at: 2_100, current: true });
    expect(seen).toEqual([
      undefined,
      { at: 1_000, current: true },
      { at: 1_000, current: false },
      { at: 2_100, current: true },
    ]);

    stop();
  });

  it("is not current while the PLC is stopped, and after Run only once a newer value lands", () => {
    vi.useFakeTimers({ now: 1_000 });
    const { plc, transport } = boundTree();
    const speed = plc.MAIN.speed;
    const stop = observeLastUpdate(speed);
    transport.emit({ op: "status", plc: "run", mismatched: [] });
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 2 }] });
    expect(speed.lastUpdate).toEqual({ at: 1_000, current: true });

    transport.emit({ op: "status", plc: "stop", mismatched: [] });
    expect(speed.lastUpdate).toEqual({ at: 1_000, current: false });

    transport.emit({ op: "status", plc: "run", mismatched: [] });
    expect(speed.lastUpdate).toEqual({ at: 1_000, current: false });

    vi.setSystemTime(2_000);
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 2, value: 2 }] });
    expect(speed.lastUpdate).toEqual({ at: 2_000, current: true });

    stop();
  });

  it("is not current after Run when its value arrived while the PLC was stopped", () => {
    vi.useFakeTimers({ now: 1_000 });
    const { plc, transport } = boundTree();
    const speed = plc.MAIN.speed;
    const stop = observeLastUpdate(speed);
    transport.emit({ op: "status", plc: "stop", mismatched: [] });

    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 2 }] });
    expect(speed.lastUpdate).toEqual({ at: 1_000, current: false });

    transport.emit({ op: "status", plc: "run", mismatched: [] });
    expect(speed.lastUpdate).toEqual({ at: 1_000, current: false });

    stop();
  });

  it("is not current while the PLC is offline", () => {
    vi.useFakeTimers({ now: 1_000 });
    const { plc, transport } = boundTree();
    const speed = plc.MAIN.speed;
    const stop = observeLastUpdate(speed);
    transport.emit({ op: "status", plc: "run", mismatched: [] });
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 2 }] });

    transport.emit({ op: "status", plc: "offline", mismatched: [] });
    expect(speed.lastUpdate).toEqual({ at: 1_000, current: false });

    stop();
  });

  it("stays current when its catch-up value lands before the new session's first status", () => {
    vi.useFakeTimers({ now: 1_000 });
    const { plc, transport } = boundTree();
    const speed = plc.MAIN.speed;
    const stop = observeLastUpdate(speed);
    transport.emit({ op: "status", plc: "run", mismatched: [] });
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 9, value: 2 }] });

    vi.setSystemTime(2_000);
    transport.setState(ConnectionState.disconnected);
    transport.setState(ConnectionState.connecting);
    transport.emit(hello);
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: catchUpSeq, value: 2 }] });
    expect(speed.lastUpdate).toEqual({ at: 2_000, current: true });

    transport.emit({ op: "status", plc: "run", mismatched: [] });
    expect(speed.lastUpdate).toEqual({ at: 2_000, current: true });

    stop();
  });

  it("reports no unreadable answer before a store is bound", () => {
    const plc = createRoot<FixtureTree>(descriptor);

    expect(plc.MAIN.speed.unreadable).toBeUndefined();
  });

  it("reports the gateway's unreadable answer for its own path only", async () => {
    const { plc, transport } = boundTree();
    const stop = observeValue(plc.MAIN.speed);
    await nextTick();

    transport.emit({ op: "unreadable", path: "MAIN.speed", reason: "No target.", adsError: 1796 });

    expect(plc.MAIN.speed.unreadable).toEqual({ reason: "No target.", adsError: 1796 });
    expect(plc.MAIN.stations.unreadable).toBeUndefined();
    stop();
  });

  it("clears the unreadable answer on a later value, a new hello and release", async () => {
    const { plc, transport } = boundTree();
    const unreadable: GatewayMessage = { op: "unreadable", path: "MAIN.speed", reason: "No target." };
    const seen: unknown[] = [];
    const stop = autorun(() => {
      seen.push(plc.MAIN.speed.unreadable?.reason);
    });
    await nextTick();

    transport.emit(unreadable);
    transport.emit({ op: "values", updates: [{ path: "MAIN.speed", seq: 1, value: 1 }] });
    transport.emit(unreadable);
    transport.emit(hello);
    transport.emit(unreadable);
    expect(seen).toEqual([undefined, "No target.", undefined, "No target.", undefined, "No target."]);

    stop();
    await nextTick();
    const stopAgain = observeValue(plc.MAIN.speed);
    expect(plc.MAIN.speed.unreadable).toBeUndefined();

    stopAgain();
  });

  it("reads once in the shape of its generated type", async () => {
    const { plc, transport } = boundTree();

    const reading = plc.MAIN.stations.read();
    transport.takeRead("MAIN.stations").resolve([7, 8, 9]);
    const stations = await reading;

    expect(stations.at(5)).toBe(7);
    expect(stations.at(7)).toBe(9);
    expect(transport.takeSent()).toEqual([]);
  });
});

describe("carriesAttribute", () => {
  const plc = createRoot<MarkTree>(markDescriptor);

  it("finds the attribute on the node itself", () => {
    expect(carriesAttribute(plc.Line.Fixed, "hmiReadOnly")).toBe(true);
  });

  it("finds the attribute on a parent", () => {
    expect(plc.Line.Unit.Trim.meta.attributes.hmiReadOnly).toBeUndefined();
    expect(carriesAttribute(plc.Line.Unit.Trim, "hmiReadOnly")).toBe(true);
  });

  it("finds the attribute on a grandparent", () => {
    expect(carriesAttribute(plc.Line.Unit.Drive.Speed, "hmiReadOnly")).toBe(true);
  });

  it("finds the attribute above an array element and through its struct's members", () => {
    expect(carriesAttribute(plc.Line.Unit.Temperatures.at(0), "hmiReadOnly")).toBe(true);
    expect(carriesAttribute(plc.Line.Slots.at(1).Low, "hmiReadOnly")).toBe(true);
    expect(carriesAttribute(plc.Line.Slots.at(1).High, "hmiReadOnly")).toBe(false);
  });

  it("answers false when neither the node nor anything above it carries the attribute", () => {
    expect(carriesAttribute(plc.Line.Free, "hmiReadOnly")).toBe(false);
    expect(carriesAttribute(plc.Line, "hmiReadOnly")).toBe(false);
    expect(carriesAttribute(plc.Line.Unit, "unit")).toBe(false);
  });

  it("does not mistake inherited object keys for attributes", () => {
    expect(carriesAttribute(plc.Line.Free, "constructor")).toBe(false);
  });

  it("answers from its own meta for a node of another class", () => {
    const type = { name: "INT", comment: undefined, attributes: {} };
    const marked = { meta: { comment: undefined, attributes: { hmiReadOnly: true as const }, type } };
    const plain = { meta: { comment: undefined, attributes: {}, type } };

    expect(carriesAttribute(marked, "hmiReadOnly")).toBe(true);
    expect(carriesAttribute(plain, "hmiReadOnly")).toBe(false);
  });

  it("leaves a PLC member named parent to the generated tree", () => {
    expect(plc.Line.parent.path).toBe("Line.parent");
    expect(carriesAttribute(plc.Line.parent, "hmiReadOnly")).toBe(false);
  });
});
