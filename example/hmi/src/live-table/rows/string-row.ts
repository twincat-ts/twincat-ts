import {
  type LiveNode,
  type Parsed,
  Preset,
  reject,
  StringFormatter,
  StringParser,
  StringType,
  type ValueFormatter,
  type ValueParser,
} from "@twincat-ts/react-ui";

import { plcTypes } from "../../shared/plc-types.ts";
import { type LiveRowModel, shownCharacters } from "./row-model.ts";

/** Letters the full-length value repeats. */
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Text above 127; `€` is `0x80` in Windows-1252 but `U+20AC` in Unicode, so it catches code-page bugs. */
const above127Sample = "Grüße € ±°µ";

/** Characters a longer text keeps in front of its length. */
const keptCharacters = 72;

/** Shows a string in quotes, its first characters and length alone when the column can't hold it. */
class ShortString implements ValueFormatter<string> {
  readonly #type: StringType;
  readonly #formatter: StringFormatter;

  constructor(type: StringType) {
    this.#type = type;
    this.#formatter = new StringFormatter(type);
  }

  text(value: string): string {
    const characters = Array.from(value);
    if (characters.length <= shownCharacters) {
      return this.#formatter.text(value);
    }

    return `"${characters.slice(0, keptCharacters).join("")}…" (len ${String(this.#type.measure(value))})`;
  }

  brief(value: string): string {
    return this.#formatter.brief(value);
  }
}

/** Reads typed text, taking an empty box as nothing typed, so a stray Enter never clears a string; the menu's `Empty` does that. */
class TypedString implements ValueParser<string> {
  readonly placeholder: string;
  readonly #parser: StringParser;

  constructor(type: StringType) {
    this.#parser = new StringParser(type);
    this.placeholder = this.#parser.placeholder;
  }

  parse(entry: string): Parsed<string> {
    return entry === "" ? reject("Enter a text.") : this.#parser.parse(entry);
  }

  hint(entry: string): string | undefined {
    return this.#parser.hint(entry);
  }
}

/** One string symbol's row. */
export class StringRow implements LiveRowModel<string> {
  readonly node: LiveNode<string>;
  readonly typeLabel: string;
  readonly formatter: ValueFormatter<string>;
  readonly parser: ValueParser<string>;
  readonly presets: readonly Preset<string>[];
  readonly cleared = "";
  readonly #whole: StringFormatter;

  /** Throws when `meta.type.name` names no string type. */
  constructor(node: LiveNode<string>) {
    const typeName = node.meta.type.name;
    const type = StringType.of(node.meta, plcTypes);
    if (type === undefined) {
      throw new TypeError(`${node.path} has type ${typeName}, which is no STRING type.`);
    }

    this.node = node;
    this.typeLabel = typeName === type.name ? type.label : `${typeName} : ${type.label}`;
    this.#whole = new StringFormatter(type);
    this.formatter = new ShortString(type);
    this.parser = new TypedString(type);
    this.presets = presetsOf(type);
  }

  /** The whole text in quotes, or `undefined` while the column already shows it. */
  full(value: string): string | undefined {
    const whole = this.#whole.text(value);
    return whole === this.formatter.text(value) ? undefined : whole;
  }

  /** The bare text, without the quotes the column shows. */
  entry(value: string): string {
    return value;
  }
}

/** The menu of `type`; the non-ASCII sample is cut to fit, and left out when none of its characters above 127 fits. */
function presetsOf(type: StringType): readonly Preset<string>[] {
  const pattern = alphabet.repeat(Math.ceil(type.length / alphabet.length)).slice(0, type.length);
  const above127 = type.leadingFit(above127Sample);
  const presets = [new Preset("Empty", ""), new Preset("Full length", pattern, type.capacity)];
  if (StringType.nonAscii(above127) === 0) {
    return presets;
  }

  return [...presets, new Preset("Non-ASCII", above127)];
}
