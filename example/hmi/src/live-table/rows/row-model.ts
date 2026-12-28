import type { LiveNode, Preset, ValueFormatter, ValueParser } from "@twincat-ts/react-ui";

import { plcTypes } from "../../shared/plc-types.ts";

/** Characters the Live Value column shows whole, on its two lines; every `STRING` of the default length fits. */
export const shownCharacters = 88;

/** One symbol of the table: its node, how its value displays, and how it is written. */
export interface LiveRowModel<T> {
  readonly node: LiveNode<T>;
  /** The datatype column, such as `INT`, or `T_Speed : LREAL` for an alias. */
  readonly typeLabel: string;
  readonly formatter: ValueFormatter<T>;
  /** How the value reads in hex; left out on a type with no hex form. */
  readonly hex?: ValueFormatter<T>;
  /** Reads the box's text; left out on a type the row writes with `toggled`. */
  readonly parser?: ValueParser<T>;
  /** The values in the box's menu. */
  readonly presets: readonly Preset<T>[];
  /** The value `Toggle` writes over `value`. */
  toggled?(value: T): T;
  /** The whole value, when the column cuts it short. */
  full?(value: T): string | undefined;
  /** The text that stands for `value` in a box; the formatter's text when left out. */
  entry?(value: T): string;
  /** The value an emptied array cell stands for; left out on a type with no empty value. */
  readonly cleared?: T;
  /** Why the page never writes this type. */
  readonly fixedNote?: string;
}

/** The text that stands for `value` in a box, which the row's parser reads back. */
export function entryOf<T>(model: LiveRowModel<T>, value: T): string {
  return model.entry?.(value) ?? model.formatter.text(value);
}

/** A type's name with the base type an alias or enum stands on, such as `T_Speed : LREAL`; a subrange already names its own. */
export function typeLabelOf(typeName: string): string {
  const base = plcTypes.baseOf(typeName);
  return base === undefined || typeName.startsWith(base) ? typeName : `${typeName} : ${base}`;
}
