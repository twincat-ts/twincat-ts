import { accept, type Parsed } from "@twincat-ts/react-ui";

import { entryOf, type LiveRowModel } from "../rows/row-model.ts";

/** What one member or element will hold: the text in its box, and the value that text stands for. */
export class DraftEntry {
  /** The text in the box; empty for a value set without typing. */
  readonly text: string;
  readonly parsed: Parsed<unknown>;

  constructor(text: string, parsed: Parsed<unknown>) {
    this.text = text;
    this.parsed = parsed;
  }

  /** What `text` stands for on a row of `model`. */
  static typed(text: string, model: LiveRowModel<unknown>): DraftEntry {
    const parsed = model.parser?.parse(text) ?? { ok: false, error: "Takes no typed text." };
    return new DraftEntry(text, parsed);
  }

  /** A `value` set without typing, with the text that stands for it on a row of `model`. */
  static picked(value: unknown, model: LiveRowModel<unknown>): DraftEntry {
    return new DraftEntry(model.parser === undefined ? "" : entryOf(model, value), accept(value));
  }

  /** Why the text stands for no value, or `undefined` while it does. */
  get error(): string | undefined {
    return this.parsed.ok ? undefined : this.parsed.error;
  }

  /** The value as the row shows values, or `undefined` while the box's own text already says it. */
  shown(model: LiveRowModel<unknown>): string | undefined {
    if (!this.parsed.ok) {
      return undefined;
    }

    const saysItself = this.text !== "" && this.text === entryOf(model, this.parsed.value);
    return saysItself ? undefined : model.formatter.text(this.parsed.value);
  }
}

/** Changes under one row, by member path or element label, held until they are written together. */
export class RowDraft {
  /** No changes yet. */
  static readonly empty = new RowDraft(new Map());
  readonly entries: ReadonlyMap<string, DraftEntry>;

  constructor(entries: ReadonlyMap<string, DraftEntry>) {
    this.entries = entries;
  }

  /** This draft with `key` changed to `entry`, or back to the live value when `entry` is `undefined`. */
  with(key: string, entry: DraftEntry | undefined): RowDraft {
    const entries = new Map(this.entries);
    if (entry === undefined) {
      entries.delete(key);
    } else {
      entries.set(key, entry);
    }

    return new RowDraft(entries);
  }

  /** The changes that stand for a value, by key. */
  get values(): ReadonlyMap<string, unknown> {
    const values = new Map<string, unknown>();
    for (const [key, { parsed }] of this.entries) {
      if (parsed.ok) {
        values.set(key, parsed.value);
      }
    }

    return values;
  }

  /** The first change that stands for no value, such as `[2, 3]: Not an integer`; `undefined` when every one does. */
  get error(): string | undefined {
    for (const [key, { error }] of this.entries) {
      if (error !== undefined) {
        return `${key}: ${error}`;
      }
    }

    return undefined;
  }
}
