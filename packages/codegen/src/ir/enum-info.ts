/** One enumerator of a PLC enum, as one `EnumInfo` element states it. */
export class EnumInfo {
  /** Enumerator name, such as `Sub1`. */
  readonly name: string;
  /** Enumerator value, exact for any integer base type. */
  readonly value: bigint;
  /** Trimmed comment, when the enumerator has one. */
  readonly comment: string | undefined;

  constructor(name: string, value: bigint, comment: string | undefined) {
    this.name = name;
    this.value = value;
    this.comment = comment;
  }
}
