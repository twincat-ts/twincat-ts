import { type ArrayDim, splitOuterArray } from "../../ir/array-dim.ts";
import type { DataType } from "../../ir/data-type.ts";
import type { PointerBits, Program } from "../../ir/program.ts";
import { TypeRef } from "../../ir/type-ref.ts";
import { isIdentifierName, isReservedWord } from "../identifiers.ts";
import { type EmitWarning, opaqueBrandName, opaqueHelperName, OpaqueTypes } from "./opaque.ts";
import { isUnsupportedPrimitive, primitiveType, TsPrimitive } from "./primitive-map.ts";

/** Name the emitted code uses for `PlcArray` from `@twincat-ts/protocol`; the caller imports it. */
export const plcArrayName = "PlcArray";

/** Name of the types file's export that holds every enum's and alias's base type and every subrange's bounds. */
export const typeInfoExportName = "typeInfo";

/** How the types file declares a data type. */
export const DeclarationKind = {
  /** An `interface`, for a struct, union, function block, program or global variable list. */
  interface: "interface",
  /** An `as const` object plus a union of its values. */
  enum: "enum",
  /** A `type` alias, for an alias or a named array type. */
  alias: "alias",
  /** A `type` alias of `Opaque`, for a type the emitter cannot represent. */
  opaque: "opaque",
  /** No declaration; references spell the type out, as for an anonymous `ARRAY [0..3] OF INT`. */
  inline: "inline",
} as const;

/** One way the types file declares a data type. */
export type DeclarationKind = (typeof DeclarationKind)[keyof typeof DeclarationKind];

/** Options for a `TypeExpressions`. */
export interface TypeExpressionOptions {
  /** Namespace import that prefixes every declared name and `Opaque`, such as `types`; none by default. */
  readonly qualifier?: string;
}

/** Where a value is read: as a member inside its parent's value, or on its own path. */
const ValuePlace = {
  member: "member",
  path: "path",
} as const;

type ValuePlace = (typeof ValuePlace)[keyof typeof ValuePlace];

/** The primitive a pointer's value is typed as: its address, as wide as the target's pointers. */
const addressType = "PVOID";

type Declaration =
  | { readonly kind: "interface" | "enum" }
  | { readonly kind: "alias" | "inline"; readonly target: TypeRef }
  | { readonly kind: "opaque"; readonly reason: string };

/**
 * Maps IR type references to TypeScript type expressions, and data types to their declared names.
 * Names are unique per program and depend only on the `.tmc`, so every instance over one program agrees.
 */
export class TypeExpressions {
  readonly #program: Program;
  readonly #names: TypeNames;
  readonly #opaque: OpaqueTypes;
  readonly #qualifier: string;
  readonly #declarations = new Map<DataType, Declaration>();
  #usesPlcArray = false;

  constructor(program: Program, options: TypeExpressionOptions = {}) {
    this.#program = program;
    this.#names = new TypeNames(program.dataTypes);
    this.#qualifier = options.qualifier ?? "";
    this.#opaque = new OpaqueTypes(this.#qualify(opaqueHelperName));
  }

  /** Warnings for every opaque type the expressions so far contain. */
  get warnings(): readonly EmitWarning[] {
    return this.#opaque.warnings;
  }

  /** Whether an expression so far contains `PlcArray`, so the output must import it. */
  get usesPlcArray(): boolean {
    return this.#usesPlcArray;
  }

  /** Whether an expression so far contains `Opaque`, so the output needs the helper. */
  get usesOpaque(): boolean {
    return this.#opaque.isUsed;
  }

  /** `[bit]` Pointer width on the program's target, or undefined when the `.tmc` states none. */
  get pointerBits(): PointerBits | undefined {
    return this.#program.pointerBits;
  }

  /** The unqualified name the types file declares `dataType` under, such as `Tc2_System_Global_Variables`. */
  declaredName(dataType: DataType): string {
    return this.#names.nameOf(dataType);
  }

  /** How the types file declares `dataType`. */
  kindOf(dataType: DataType): DeclarationKind {
    return this.#declarationOf(dataType).kind;
  }

  /**
   * The TypeScript type of a member of `ref` with array dimensions `dims`, such as `readonly ST_Axis[]`; a `REFERENCE TO T` is `T | undefined`.
   * `subject` names the value, such as `ST_ComponentF.PointerToStruct`, in any warning.
   */
  valueType(ref: TypeRef, dims: readonly ArrayDim[], subject: string): string {
    return this.#valueType(ref, dims, subject, ValuePlace.member);
  }

  /** The TypeScript type of a value of `ref` read on its own path: as `valueType`, but a `REFERENCE TO T` is `T`. */
  pathType(ref: TypeRef, dims: readonly ArrayDim[], subject: string): string {
    return this.#valueType(ref, dims, subject, ValuePlace.path);
  }

  #valueType(ref: TypeRef, dims: readonly ArrayDim[], subject: string, place: ValuePlace): string {
    if (dims.length === 0) {
      return this.#elementType(ref, subject, place);
    }

    const { outer, inner } = splitOuterArray(dims);
    const element = this.#valueType(ref, inner, subject, place);
    if (outer.some((dim) => !dim.isZeroBased)) {
      this.#usesPlcArray = true;
      return `${plcArrayName}<${element}>`;
    }

    return outer.reduce((nested) => `readonly ${parenthesized(nested)}[]`, element);
  }

  /** The TypeScript type of a value of `dataType`: its qualified declared name, or the spelled-out type of an inline one. */
  reference(dataType: DataType, subject: string): string {
    const declaration = this.#declarationOf(dataType);
    if (declaration.kind === DeclarationKind.inline) {
      return this.valueType(declaration.target, dataType.arrayDims, subject);
    }

    return this.#qualify(this.declaredName(dataType));
  }

  /** The right-hand side of `dataType`'s `type` alias; throws for an interface or enum. */
  aliasTarget(dataType: DataType): string {
    const declaration = this.#declarationOf(dataType);
    switch (declaration.kind) {
      case DeclarationKind.opaque: {
        return this.#opaque.expression(dataType.name, dataType.name, declaration.reason);
      }
      case DeclarationKind.alias:
      case DeclarationKind.inline: {
        return this.valueType(declaration.target, dataType.arrayDims, dataType.name);
      }
      default: {
        throw new Error(`${dataType.name} is declared as an ${declaration.kind}, not as a type alias.`);
      }
    }
  }

  #elementType(ref: TypeRef, subject: string, place: ValuePlace): string {
    if (ref.isReference) {
      const target = this.#elementType(dereferenced(ref), subject, ValuePlace.path);
      return place === ValuePlace.member ? `${target} | undefined` : target;
    }

    if (ref.isPointer) {
      return primitiveType(addressType, this.#program.pointerBits) ?? TsPrimitive.pointerSized;
    }

    const dataType = this.#program.resolve(ref);
    if (dataType !== undefined) {
      return this.reference(dataType, subject);
    }

    const primitive = primitiveType(ref.name, this.#program.pointerBits);
    if (primitive !== undefined) {
      return primitive;
    }

    const reason = isUnsupportedPrimitive(ref.name)
      ? `${ref.name} is not supported.`
      : `the .tmc does not define ${ref.name}.`;
    return this.#opaque.expression(ref.name, subject, reason);
  }

  #declarationOf(dataType: DataType): Declaration {
    const known = this.#declarations.get(dataType);
    if (known !== undefined) {
      return known;
    }

    const declaration = this.#classify(dataType);
    this.#declarations.set(dataType, declaration);
    return declaration;
  }

  #classify(dataType: DataType): Declaration {
    if (dataType.isEnum) {
      return { kind: DeclarationKind.enum };
    }

    const { baseType, extendsType } = dataType;
    if (baseType !== undefined && dataType.members.length === 0 && extendsType === undefined) {
      const kind = isIdentifierName(dataType.name) ? DeclarationKind.alias : DeclarationKind.inline;
      return { kind, target: baseType };
    }

    if (dataType.isArray) {
      return opaque("it is an array type without an element type.");
    }

    const base = extendsType === undefined ? undefined : this.#program.resolve(extendsType);
    if (extendsType !== undefined && (base === undefined || this.kindOf(base) !== DeclarationKind.interface)) {
      return opaque(`it extends ${extendsType.name}, which is not emitted as an interface.`);
    }

    return { kind: DeclarationKind.interface };
  }

  #qualify(name: string): string {
    return this.#qualifier === "" ? name : `${this.#qualifier}.${name}`;
  }
}

function opaque(reason: string): Declaration {
  return { kind: DeclarationKind.opaque, reason };
}

/** The type a `REFERENCE TO` names, read through the reference. */
function dereferenced(ref: TypeRef): TypeRef {
  const { name, guid, namespace, pointerDepth } = ref;
  return new TypeRef({ name, guid, namespace, pointerDepth, isReference: false });
}

/** `expression` wrapped in parentheses unless it is a plain or generic name, so `[]` binds to all of it. */
function parenthesized(expression: string): string {
  return /^[\p{ID_Continue}$.]+(<.*>)?$/u.test(expression) ? expression : `(${expression})`;
}

/** Names the emitted code declares itself or refers to, which a PLC type must not shadow. */
const generatedNames = new Set([plcArrayName, opaqueHelperName, opaqueBrandName, typeInfoExportName, "Uint8Array"]);

/** TypeScript's built-in type names, which cannot name a type alias or interface. */
const typeKeywords = new Set([
  "any",
  "bigint",
  "boolean",
  "never",
  "number",
  "object",
  "string",
  "symbol",
  "undefined",
  "unknown",
]);

/**
 * The declared TypeScript name of every data type of a program.
 * A name two types share goes to the one without a namespace; the others take a `<namespace>_` prefix,
 * ordered by namespace and then GUID, and a `_2`, `_3` suffix when the prefixed name is still taken.
 */
class TypeNames {
  readonly #names = new Map<DataType, string>();
  readonly #taken = new Set<string>();

  constructor(dataTypes: readonly DataType[]) {
    const prefixed: DataType[] = [];
    for (const [candidate, group] of Map.groupBy(dataTypes, (dataType) => identifierFor(dataType.name))) {
      const unqualified = group.filter((dataType) => dataType.namespace === undefined);
      const owner = group.length === 1 ? group[0] : unqualified.length === 1 ? unqualified[0] : undefined;
      if (owner !== undefined) {
        this.#claim(owner, candidate);
      }

      prefixed.push(...group.filter((dataType) => dataType !== owner));
    }

    for (const dataType of prefixed.toSorted(byNamespaceThenGuid)) {
      const qualified = dataType.namespace === undefined ? dataType.name : `${dataType.namespace}_${dataType.name}`;
      this.#claim(dataType, identifierFor(qualified));
    }
  }

  /** The declared name of `dataType`; throws when it is not a data type of this program. */
  nameOf(dataType: DataType): string {
    const name = this.#names.get(dataType);
    if (name === undefined) {
      throw new Error(`${dataType.name} is not a data type of this program.`);
    }

    return name;
  }

  #claim(dataType: DataType, candidate: string): void {
    let name = candidate;
    for (let suffix = 2; this.#taken.has(name); suffix += 1) {
      name = `${candidate}_${String(suffix)}`;
    }

    this.#taken.add(name);
    this.#names.set(dataType, name);
  }
}

/** `name` made a valid TypeScript type name: invalid characters become `_`, and a reserved name gains a trailing `_`. */
function identifierFor(name: string): string {
  const replaced = name.replaceAll(/[^\p{ID_Continue}$]/gu, "_");
  const started = /^[\p{ID_Start}$_]/u.test(replaced) ? replaced : `_${replaced}`;
  const isTaken = isReservedWord(started) || typeKeywords.has(started) || generatedNames.has(started);
  return isTaken ? `${started}_` : started;
}

function byNamespaceThenGuid(left: DataType, right: DataType): number {
  return compareText(left.namespace ?? "", right.namespace ?? "") || compareText(left.guid ?? "", right.guid ?? "");
}

function compareText(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}
