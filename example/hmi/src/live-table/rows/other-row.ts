import { briefOf, LeafFamily, LeafFormatter, LeafType, type LiveNode, type Preset, type ValueFormatter } from "@twincat-ts/react-ui";

import { plcTypes } from "../../shared/plc-types.ts";
import { type LiveRowModel, shownCharacters, typeLabelOf } from "./row-model.ts";

/** Why the page never writes a type, by its family. */
const fixedNotes: Readonly<Partial<Record<LeafFamily, string>>> = {
  [LeafFamily.address]: "Read-only: a memory address",
  [LeafFamily.reference]: "Read-only: shows the value it refers to",
};

/** A row the page only reads: a pointer as its address, a reference as its target's value, or a type it has no control for. */
export class OtherRow implements LiveRowModel<unknown> {
  readonly node: LiveNode<unknown>;
  readonly typeLabel: string;
  readonly formatter: ValueFormatter<unknown>;
  readonly presets: readonly Preset<unknown>[] = [];
  readonly fixedNote: string | undefined;
  readonly #whole: LeafFormatter;

  constructor(node: LiveNode<unknown>) {
    const type = LeafType.of(node.meta.type.name, plcTypes);
    const whole = new LeafFormatter(type);
    this.node = node;
    this.typeLabel = typeLabelOf(node.meta.type.name);
    this.formatter = {
      text: (value) => {
        const text = whole.text(value);
        return text.length > shownCharacters ? briefOf(whole, value) : text;
      },
    };
    this.fixedNote = fixedNotes[type.family];
    this.#whole = whole;
  }

  /** Every member of a referenced struct, or `undefined` while the column already shows the value. */
  full(value: unknown): string | undefined {
    const whole = this.#whole.text(value);
    return whole === this.formatter.text(value) ? undefined : whole;
  }
}
