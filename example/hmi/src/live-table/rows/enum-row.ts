import {
  type EnumMembers,
  EnumRowModel,
  type EnumType,
  type EnumValue,
  type LiveNode,
  type Preset,
  type ValueFormatter,
  type ValueParser,
} from "@twincat-ts/react-ui";

import { plcTypes } from "../../shared/plc-types.ts";
import type { LiveRowModel } from "./row-model.ts";

/** One enum symbol's row: its box takes a member name or any number, and its menu lists the members. */
export class EnumRow implements LiveRowModel<EnumValue> {
  readonly node: LiveNode<EnumValue>;
  readonly typeLabel: string;
  readonly formatter: ValueFormatter<EnumValue>;
  readonly parser: ValueParser<EnumValue>;
  readonly presets: readonly Preset<EnumValue>[];
  readonly #type: EnumType;

  /** `members` is the generated enum object of the node's type. */
  constructor(node: LiveNode<EnumValue>, members: EnumMembers) {
    const model = new EnumRowModel(node, members, plcTypes);
    this.node = node;
    this.typeLabel = model.type.label;
    this.formatter = model.formatter;
    this.parser = model.parser;
    this.presets = model.members;
    this.#type = model.type;
  }

  /** The member's name, or the number of an undeclared value. */
  entry(value: EnumValue): string {
    return this.#type.memberOf(value)?.name ?? String(value);
  }
}
