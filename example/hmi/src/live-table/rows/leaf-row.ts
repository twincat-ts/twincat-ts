import {
  type EnumMembers,
  type EnumValue,
  FloatWidth,
  int64TypeOf,
  integerRangeOf,
  LeafFamily,
  LeafType,
  type LiveNode,
  StringType,
  time32TypeOf,
} from "@twincat-ts/react-ui";

import { plcTypes } from "../../shared/plc-types.ts";
import { BooleanRow } from "./boolean-row.ts";
import { EnumRow } from "./enum-row.ts";
import { FloatRow } from "./float-row.ts";
import { IntegerRow, type IntegerValue } from "./integer-row.ts";
import { OtherRow } from "./other-row.ts";
import type { LiveRowModel } from "./row-model.ts";
import { StringRow } from "./string-row.ts";
import { TimeRow, type TimeValue } from "./time-row.ts";

/** The row of a node that holds one value, picked by its PLC type; a type with no control gets a read-only row. */
export function leafRowOf(node: LiveNode<unknown>): LiveRowModel<unknown> {
  if (holdsEnum(node)) {
    return new EnumRow(node, membersOf(node));
  }

  if (holdsTime(node)) {
    return new TimeRow(node);
  }

  if (holdsInteger(node)) {
    return new IntegerRow(node);
  }

  if (holdsFloat(node)) {
    return new FloatRow(node);
  }

  if (holdsBoolean(node)) {
    return new BooleanRow(node);
  }

  return holdsString(node) ? new StringRow(node) : new OtherRow(node);
}

function holdsEnum(node: LiveNode<unknown>): node is LiveNode<EnumValue> {
  return plcTypes.enumMembers(node.meta.type.name) !== undefined;
}

function membersOf(node: LiveNode<EnumValue>): EnumMembers {
  return Object.fromEntries(plcTypes.enumMembers(node.meta.type.name) ?? []);
}

function holdsTime(node: LiveNode<unknown>): node is LiveNode<TimeValue> {
  const name = node.meta.type.name;
  return time32TypeOf(name) !== undefined || int64TypeOf(name, plcTypes)?.literal !== undefined;
}

function holdsInteger(node: LiveNode<unknown>): node is LiveNode<IntegerValue> {
  return integerRangeOf(node.meta.type.name, plcTypes) !== undefined;
}

function holdsFloat(node: LiveNode<unknown>): node is LiveNode<number> {
  return FloatWidth.of(node.meta.type.name, plcTypes) !== undefined;
}

function holdsBoolean(node: LiveNode<unknown>): node is LiveNode<boolean> {
  return LeafType.of(node.meta.type.name, plcTypes).family === LeafFamily.boolean;
}

function holdsString(node: LiveNode<unknown>): node is LiveNode<string> {
  return StringType.of(node.meta, plcTypes) !== undefined;
}
