import { type LiveNode, Preset, type ValueFormatter } from "@twincat-ts/react-ui";

import { type LiveRowModel, typeLabelOf } from "./row-model.ts";

/** Shows a bit as the PLC writes it. */
const formatter: ValueFormatter<boolean> = { text: (value) => (value ? "TRUE" : "FALSE") };

/** One `BOOL` or `BIT` symbol's row, written with a `Toggle` button. */
export class BooleanRow implements LiveRowModel<boolean> {
  readonly node: LiveNode<boolean>;
  readonly typeLabel: string;
  readonly formatter = formatter;
  /** What a whole array of bits fills with; a single bit has `Toggle` instead. */
  readonly presets = [new Preset("On", true), new Preset("Off", false)];

  constructor(node: LiveNode<boolean>) {
    this.node = node;
    this.typeLabel = typeLabelOf(node.meta.type.name);
  }

  toggled(value: boolean): boolean {
    return !value;
  }
}
