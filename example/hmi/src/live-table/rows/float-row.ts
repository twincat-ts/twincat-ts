import { FloatFormatter, FloatParser, FloatWidth, type LiveNode, Preset, type ValueFormatter } from "@twincat-ts/react-ui";

import { plcTypes } from "../../shared/plc-types.ts";
import { HexFormatter } from "./hex-formatter.ts";
import { type LiveRowModel, typeLabelOf } from "./row-model.ts";

/** One `REAL` or `LREAL` symbol's row; its hex is the IEEE bits. */
export class FloatRow implements LiveRowModel<number> {
  readonly node: LiveNode<number>;
  readonly typeLabel: string;
  readonly formatter: FloatFormatter;
  readonly hex: ValueFormatter<number>;
  readonly parser: FloatParser;
  readonly presets: readonly Preset<number>[];

  /** Throws when `meta.type.name` names no float type. */
  constructor(node: LiveNode<number>) {
    const typeName = node.meta.type.name;
    const width = FloatWidth.of(typeName, plcTypes);
    if (width === undefined) {
      throw new TypeError(`${node.path} has type ${typeName}, which is neither REAL nor LREAL.`);
    }

    this.node = node;
    this.typeLabel = typeLabelOf(typeName);
    this.formatter = new FloatFormatter(width);
    this.hex = new HexFormatter(this.formatter);
    this.parser = new FloatParser(width);
    this.presets = [
      new Preset("Zero", 0),
      new Preset("Minus zero", -0),
      new Preset("Maximum", width.max),
      new Preset("Smallest", width.smallestSubnormal),
      new Preset("Infinity", Infinity),
      new Preset("Minus infinity", -Infinity),
      new Preset("Not a number", NaN),
    ];
  }
}
