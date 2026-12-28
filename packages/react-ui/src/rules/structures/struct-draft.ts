/** One member a draft changes. */
export interface MemberChange {
  /** Member names from the struct down to the member. */
  readonly memberPath: readonly string[];
  /** The value to send. */
  readonly value: unknown;
}

/** Changes to several members of one struct, sent together; the other members keep whatever the PLC holds. */
export class StructDraft {
  readonly changes: readonly MemberChange[];

  constructor(changes: readonly MemberChange[]) {
    this.changes = changes;
  }

  /** A copy of the struct value `live` with every change in place. */
  over(live: object): object {
    return this.changes.reduce<object>((value, change) => withMember(value, change.memberPath, change.value), live);
  }
}

/** A copy of `record` with the member at `memberPath` replaced by `member`. */
function withMember(record: object, memberPath: readonly string[], member: unknown): object {
  const [name, ...rest] = memberPath;
  if (name === undefined) {
    return record;
  }

  if (rest.length === 0) {
    return { ...record, [name]: member };
  }

  const nested = new Map<string, unknown>(Object.entries(record)).get(name);
  const inner = typeof nested === "object" && nested !== null ? nested : {};
  return { ...record, [name]: withMember(inner, rest, member) };
}
