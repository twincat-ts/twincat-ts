import {
  Int64Formatter,
  Int64Parser,
  Int64Type,
  IntegerFormatter,
  IntegerParser,
  type IntegerRange,
  integerRangeOf,
  type LiveNode,
  Preset,
  type ValueFormatter,
  type ValueParser,
} from "@twincat-ts/react-ui";

import { plcTypes } from "../../shared/plc-types.ts";
import { HexFormatter } from "./hex-formatter.ts";
import { integerPresets } from "./integer-presets.ts";
import { type LiveRowModel, typeLabelOf } from "./row-model.ts";

/** An integer as the tree carries it: `bigint` on 64 bits, `number` below. */
export type IntegerValue = number | bigint;

/** One integer symbol's row, of any width. */
export class IntegerRow implements LiveRowModel<IntegerValue> {
  readonly node: LiveNode<IntegerValue>;
  readonly typeLabel: string;
  readonly formatter: ValueFormatter<IntegerValue>;
  readonly hex: ValueFormatter<IntegerValue>;
  readonly parser: ValueParser<IntegerValue>;
  readonly presets: readonly Preset<IntegerValue>[];

  /** Throws when `meta.type.name` names no integer type the generated output resolves. */
  constructor(node: LiveNode<IntegerValue>) {
    const typeName = node.meta.type.name;
    const range = integerRangeOf(typeName, plcTypes);
    if (range === undefined) {
      throw new TypeError(`${node.path} has type ${typeName}, which is no integer type.`);
    }

    const wide = range.bits === 64;
    this.node = node;
    this.typeLabel = typeLabelOf(typeName);
    this.formatter = formatterOf(range, wide);
    this.hex = new HexFormatter(this.formatter);
    this.parser = wide ? new Int64Parser(new Int64Type(range)) : new IntegerParser(range);
    this.presets = integerPresets(range).map(
      (preset) => new Preset<IntegerValue>(preset.label, wide ? preset.value : Number(preset.value), preset.shown),
    );
  }
}

function formatterOf(range: IntegerRange, wide: boolean): ValueFormatter<IntegerValue> {
  return wide ? new Int64Formatter(new Int64Type(range)) : new IntegerFormatter(range);
}
