import type { LiveNode } from "../shared/live-node.ts";
import type { TypeTable } from "../shared/type-table.ts";
import { Preset } from "../shared/preset.ts";
import { EnumFormatter } from "./enum-formatter.ts";
import { EnumRawParser } from "./enum-raw-parser.ts";
import { type EnumMembers, EnumType, type EnumValue } from "./enum-type.ts";

/** Fewest members that show as a dropdown; fewer show as a segmented control. */
const dropdownFrom = 4;

/** What one enum row shows and writes: the node, its type, formatter, `Raw` parser and member writes. */
export class EnumRowModel {
  readonly node: LiveNode<EnumValue>;
  readonly type: EnumType;
  readonly formatter: EnumFormatter;
  /** Reads the `Raw` input. */
  readonly parser: EnumRawParser;
  /** One write per declared member, in declaration order, labelled with the member name. */
  readonly members: readonly Preset<EnumValue>[];

  constructor(node: LiveNode<EnumValue>, members: EnumMembers, types: TypeTable) {
    this.node = node;
    this.type = new EnumType(node.meta.type.name, members, types);
    this.formatter = new EnumFormatter(this.type);
    this.parser = new EnumRawParser(this.type);
    this.members = this.type.members.map((member) => new Preset(member.name, member.value, String(member.value)));
  }

  /** Whether the members show as a dropdown rather than a segmented control. */
  get usesDropdown(): boolean {
    return this.members.length >= dropdownFrom;
  }

  /** The `Raw` input text that writes the member labelled `name`, or the empty text when none is. */
  entryOf(name: string): string {
    const member = this.members.find((each) => each.label === name);
    return member === undefined ? "" : String(member.value);
  }

  /** The label of the declared member the `Raw` text `entry` writes, or the empty text when it writes none. */
  choiceOf(entry: string): string {
    const parsed = this.parser.parse(entry);
    if (!parsed.ok) {
      return "";
    }

    return this.type.memberOf(parsed.value)?.name ?? "";
  }

  /** A member button's accessible name, such as `Write Green (1) to TestGlobals.TestColor`. */
  writeName(value: EnumValue): string {
    return `Write ${this.formatter.text(value)} to ${this.node.path}`;
  }
}
