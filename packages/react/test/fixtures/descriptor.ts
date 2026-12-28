import type { NodeMeta, PlcArray } from "@twincat-ts/protocol";

import type { ArrayNode } from "../../src/nodes/array-node.ts";
import type { RootDescriptor } from "../../src/nodes/create-root.ts";
import type { LeafNode } from "../../src/nodes/leaf-node.ts";
import type { StructNode } from "../../src/nodes/struct-node.ts";

function plain(typeName: string): NodeMeta {
  return {
    comment: undefined,
    attributes: {},
    type: { name: typeName, comment: undefined, attributes: {} },
  };
}

/** A hand-written target: a leaf, nested structs, a 0-based array, a non-zero-based array and a 2-D array. */
export const descriptor = {
  members: [
    {
      kind: "struct",
      segment: "MAIN",
      meta: plain("MAIN"),
      members: [
        {
          kind: "leaf",
          segment: "speed",
          meta: {
            comment: "Conveyor speed setpoint",
            attributes: { unit: "mm/s", hmiEditable: true },
            type: { name: "LREAL", comment: undefined, attributes: {} },
          },
        },
        {
          kind: "struct",
          segment: "motor",
          meta: plain("ST_Motor"),
          members: [
            { kind: "leaf", segment: "ready", meta: plain("BOOL") },
            {
              kind: "struct",
              segment: "drive",
              meta: plain("ST_Drive"),
              members: [{ kind: "leaf", segment: "velocity", meta: plain("LREAL") }],
            },
          ],
        },
        {
          kind: "array",
          segment: "temperatures",
          meta: plain("ARRAY [0..2] OF REAL"),
          bounds: [{ lower: 0, upper: 2 }],
          element: { kind: "leaf", meta: plain("REAL") },
        },
        {
          kind: "array",
          segment: "stations",
          meta: plain("ARRAY [5..7] OF INT"),
          bounds: [{ lower: 5, upper: 7 }],
          element: { kind: "leaf", meta: plain("INT") },
        },
        {
          kind: "array",
          segment: "grid",
          meta: plain("ARRAY [1..2, 0..2] OF ST_Cell"),
          bounds: [
            { lower: 1, upper: 2 },
            { lower: 0, upper: 2 },
          ],
          element: {
            kind: "struct",
            meta: plain("ST_Cell"),
            members: [{ kind: "leaf", segment: "count", meta: plain("DINT") }],
          },
        },
      ],
    },
    {
      kind: "struct",
      segment: "GVL",
      meta: plain("GVL"),
      members: [{ kind: "leaf", segment: "cycles", meta: plain("UDINT") }],
    },
  ],
} as const satisfies RootDescriptor;

/** Value of `ST_Drive`. */
export interface Drive {
  readonly velocity: number;
}

/** Value of `ST_Motor`. */
export interface Motor {
  readonly ready: boolean;
  readonly drive: Drive;
}

/** Value of `ST_Cell`. */
export interface Cell {
  readonly count: number;
}

/** Value of the `MAIN` program. */
export interface Main {
  readonly speed: number;
  readonly motor: Motor;
  readonly temperatures: readonly number[];
  readonly stations: PlcArray<number>;
  readonly grid: PlcArray<Cell>;
}

/** The node tree codegen would generate for `descriptor`. */
export interface FixtureTree {
  readonly MAIN: StructNode<
    Main,
    {
      speed: LeafNode<number>;
      motor: StructNode<Motor, { ready: LeafNode<boolean>; drive: StructNode<Drive, { velocity: LeafNode<number> }> }>;
      temperatures: ArrayNode<readonly number[], LeafNode<number>>;
      stations: ArrayNode<PlcArray<number>, LeafNode<number>>;
      grid: ArrayNode<PlcArray<Cell>, StructNode<Cell, { count: LeafNode<number> }>>;
    }
  >;
  readonly GVL: StructNode<{ readonly cycles: number }, { cycles: LeafNode<number> }>;
}
