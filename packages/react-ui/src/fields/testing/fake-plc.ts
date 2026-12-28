import type { NodeDescriptor, NodeMeta } from "@twincat-ts/protocol";
import { type ArrayNode, connect, createRoot, type LeafNode, type RootDescriptor, type StructNode } from "@twincat-ts/react";

import { FakeGateway } from "../../hooks/testing/fake-gateway.ts";
import type { EnumValue } from "../../rules/enums/enum-type.ts";

/** A descriptor's `meta` for a PLC type, with `attributes` on the node itself. */
function meta(typeName: string, attributes: NodeMeta["attributes"] = {}): NodeMeta {
  return { comment: undefined, attributes, type: { name: typeName, comment: undefined, attributes: {} } };
}

const marked = { hmiReadOnly: true } as const;

/** The members both the open struct and the marked struct hold. */
const members: readonly NodeDescriptor[] = [
  { kind: "leaf", segment: "speed", meta: meta("LREAL") },
  { kind: "leaf", segment: "color", meta: meta("E_Color") },
  { kind: "leaf", segment: "mode", meta: meta("E_Mode") },
  {
    kind: "array",
    segment: "cells",
    meta: meta("ARRAY [-1..0] OF INT"),
    bounds: [{ lower: -1, upper: 0 }],
    element: { kind: "leaf", meta: meta("INT") },
  },
];

/** The nodes both the open struct and the marked struct hold. */
interface FakeMembers {
  speed: LeafNode<number>;
  color: LeafNode<EnumValue>;
  mode: LeafNode<EnumValue>;
  cells: ArrayNode<number>;
}

const descriptor: RootDescriptor = {
  members: [
    { kind: "struct", segment: "MAIN", meta: meta("ST_Main"), members },
    { kind: "struct", segment: "LOCKED", meta: meta("ST_Main", marked), members },
    {
      kind: "struct",
      segment: "MIXED",
      meta: meta("ST_Mixed"),
      members: [
        { kind: "leaf", segment: "open", meta: meta("LREAL") },
        { kind: "leaf", segment: "shut", meta: meta("LREAL", marked) },
      ],
    },
  ],
};

/** The tree `connectFakePlc` connects; only `LOCKED` itself carries the mark, not its members. */
export interface FakePlc {
  readonly MAIN: StructNode<object, FakeMembers>;
  readonly LOCKED: StructNode<object, FakeMembers>;
  readonly MIXED: StructNode<object, { open: LeafNode<number>; shut: LeafNode<number> }>;
}

/** A fresh tree connected to a fresh `FakeGateway` as the app's one connection. */
export function connectFakePlc(): { readonly plc: FakePlc; readonly gateway: FakeGateway } {
  const plc = createRoot<FakePlc>(descriptor);
  const gateway = new FakeGateway();
  connect(plc, { transport: gateway });
  return { plc, gateway };
}

/** Keeps each write in flight, still recording its value, until the returned call ends the latest one. */
export function holdWrites(gateway: FakeGateway): () => void {
  const record = gateway.write.bind(gateway);
  let finish = (): void => undefined;

  gateway.write = (path, value) => {
    void record(path, value);
    return new Promise((resolve) => {
      finish = resolve;
    });
  };

  return () => {
    finish();
  };
}
