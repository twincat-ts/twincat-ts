/** The base type and subrange bounds codegen emits for one enum, alias or subrange type. */
export interface TypeDetail {
  /** The base type's name, such as `INT` or another alias. */
  readonly base: string;
  /** The subrange's lower bound; absent on a type without bounds. */
  readonly min?: number | bigint;
  /** The subrange's upper bound; absent on a type without bounds. */
  readonly max?: number | bigint;
}

/** The generated `types.ts` module, or the part of it a table reads. */
export interface GeneratedTypes {
  /** The details of every enum, alias and subrange, by PLC type name. */
  readonly typeInfo: Readonly<Record<string, TypeDetail>>;
}

/** One PLC's declared types by name, as codegen emitted them: aliases, subranges and enums. */
export class TypeTable {
  /** A PLC that declares no types of its own. */
  static readonly empty = new TypeTable({ typeInfo: {} });
  readonly #details: ReadonlyMap<string, TypeDetail>;
  readonly #exports: ReadonlyMap<string, unknown>;

  constructor(generated: GeneratedTypes) {
    this.#details = new Map(Object.entries(generated.typeInfo));
    this.#exports = new Map(Object.entries(generated));
  }

  /** What codegen emitted for `typeName`, or `undefined` for an elementary or unknown type. */
  detail(typeName: string): TypeDetail | undefined {
    return this.#details.get(typeName);
  }

  /** The base type `typeName` is declared on, or `undefined` when it declares none. */
  baseOf(typeName: string): string | undefined {
    return this.#details.get(typeName)?.base;
  }

  /** The members of the generated enum object `typeName`, or `undefined` when there is none. */
  enumMembers(typeName: string): ReadonlyMap<string, number | bigint> | undefined {
    const candidate = this.#exports.get(typeName);
    if (typeof candidate !== "object" || candidate === null) {
      return undefined;
    }

    const entries = Object.entries(candidate);
    const numeric = entries.every(([, value]) => typeof value === "number" || typeof value === "bigint");
    return numeric ? new Map<string, number | bigint>(entries) : undefined;
  }
}
