import {
  Int64Parser,
  Int64Type,
  int64TypeOf,
  IntegerLiteral,
  type IntegerRange,
  type LiveNode,
  Preset,
  Time32Parser,
  time32TypeOf,
  type TimeLiteral,
  type ValueFormatter,
  type ValueParser,
} from "@twincat-ts/react-ui";

import { plcTypes } from "../../shared/plc-types.ts";
import { HexFormatter } from "./hex-formatter.ts";
import type { LiveRowModel } from "./row-model.ts";
import { timePresets } from "./time-presets.ts";

/** A time type's stored count as the tree carries it: `bigint` on 64 bits, `number` below. */
export type TimeValue = number | bigint;

/** What the row needs of a time type of either width. */
export interface TimeType {
  readonly range: IntegerRange;
  readonly literal: TimeLiteral;
}

/** Shows a stored count as its IEC literal alone, such as `T#1s`. */
class TimeFormatter implements ValueFormatter<TimeValue> {
  readonly #literal: TimeLiteral;
  readonly #count: IntegerLiteral;

  constructor(type: TimeType) {
    this.#literal = type.literal;
    this.#count = new IntegerLiteral(type.range);
  }

  text(value: TimeValue): string {
    return this.#literal.format(BigInt(value));
  }

  bytes(value: TimeValue): string {
    return this.#count.hex(BigInt(value));
  }

  /** The whole literal, because one cut short states another time. */
  brief(value: TimeValue): string {
    return this.text(value);
  }
}

/** One time or date symbol's row, of either width. */
export class TimeRow implements LiveRowModel<TimeValue> {
  readonly node: LiveNode<TimeValue>;
  readonly typeLabel: string;
  readonly formatter: ValueFormatter<TimeValue>;
  readonly hex: ValueFormatter<TimeValue>;
  readonly parser: ValueParser<TimeValue>;
  readonly presets: readonly Preset<TimeValue>[];

  /** Throws when `meta.type.name` names no time type. */
  constructor(node: LiveNode<TimeValue>) {
    const typeName = node.meta.type.name;
    const narrow = time32TypeOf(typeName);
    const type = narrow ?? wideTypeOf(typeName);
    if (type === undefined) {
      throw new TypeError(`${node.path} has type ${typeName}, which is no time type.`);
    }

    this.node = node;
    this.typeLabel = type.range.name;
    this.formatter = new TimeFormatter(type);
    this.hex = new HexFormatter(this.formatter);
    this.parser = narrow === undefined ? new Int64Parser(new Int64Type(type.range, type.literal)) : new Time32Parser(narrow);
    this.presets = timePresets(type).map(
      (preset) => new Preset<TimeValue>(preset.label, narrow === undefined ? preset.value : Number(preset.value)),
    );
  }
}

/** The 64-bit time type `typeName` names, or `undefined` for any other type, a plain 64-bit integer included. */
function wideTypeOf(typeName: string): TimeType | undefined {
  const type = int64TypeOf(typeName, plcTypes);
  return type?.literal === undefined ? undefined : { range: type.range, literal: type.literal };
}
