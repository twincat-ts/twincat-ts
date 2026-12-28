import { LayoutKind, type LayoutMember, StringEncoding, type TypeLayout } from "@twincat-ts/protocol";
import { ADS, type AdsDataType } from "@twincat-ts/ads-client";

/** The fields of an ads-client data-type declaration that decide its layout. */
export interface DataTypeDeclaration extends Pick<
  AdsDataType,
  "name" | "type" | "size" | "offset" | "flags" | "adsDataType" | "arrayInfos" | "attributes"
> {
  /** Members in memory order, inherited members first. */
  readonly subItems: readonly DataTypeDeclaration[];
}

/** Reads every data-type declaration of the PLC program. */
export interface DataTypeSource {
  /** ads-client's data-type upload, keyed by lowercase type name; `false` keeps each declaration one level deep. */
  getDataTypes(buildFullTypes: boolean): Promise<Readonly<Record<string, DataTypeDeclaration>>>;
}

/** Elementary types, which the layout table holds no entry for. */
const elementaryTypes = new Set([
  "BOOL",
  "BIT",
  "BYTE",
  "WORD",
  "DWORD",
  "LWORD",
  "SINT",
  "USINT",
  "INT",
  "UINT",
  "DINT",
  "UDINT",
  "LINT",
  "ULINT",
  "REAL",
  "LREAL",
  "TIME",
  "LTIME",
  "TOD",
  "TIME_OF_DAY",
  "LTOD",
  "LTIME_OF_DAY",
  "DATE",
  "LDATE",
  "DT",
  "DATE_AND_TIME",
  "LDT",
  "LDATE_AND_TIME",
  "XINT",
  "UXINT",
  "XWORD",
  "PVOID",
  "OTCID",
]);

/** Pragma that sets a string member's encoding. */
const encodingPragma = "TcEncoding";

const pointerPrefix = "POINTER TO ";
const referencePrefix = "REFERENCE TO ";
const flags = ADS.ADS_DATA_TYPE_FLAGS;
const BITS_PER_BYTE = 8;

/** A namespace qualifier at the start of an identifier, such as `Tc2_MC2.` in `Tc2_MC2.AXIS_REF`. */
const namespaceQualifier = /\b[A-Za-z_]\w*\./g;

/** `typeName` without library namespaces, as the `.tmc` spells it: `ARRAY [0..1] OF Tc2_MC2.AXIS_REF` gives `ARRAY [0..1] OF AXIS_REF`. */
export function joinNamespace(typeName: string): string {
  return typeName.replace(namespaceQualifier, "");
}

/**
 * The PLC's data types as layout entries, keyed by type name with library namespaces joined away.
 * Lookups ignore case, as ADS does.
 */
export class LiveTypeLayouts {
  readonly #declarations = new Map<string, DataTypeDeclaration>();

  constructor(declarations: Iterable<DataTypeDeclaration>) {
    for (const declaration of declarations) {
      this.#declarations.set(lookupKey(declaration.name), declaration);
    }
  }

  /** Every declaration read fresh from the PLC, never from ads-client's cache. */
  static async read(source: DataTypeSource): Promise<LiveTypeLayouts> {
    const declarations = await source.getDataTypes(false);
    return new LiveTypeLayouts(Object.values(declarations));
  }

  /** The layout of `typeName`, spelled with or without its namespace; undefined for an elementary type or one the PLC lacks. */
  get(typeName: string): TypeLayout | undefined {
    const declaration = this.#declarations.get(lookupKey(typeName));
    if (declaration === undefined || elementaryTypes.has(declaration.name.toUpperCase())) {
      return undefined;
    }

    return layoutOf(declaration);
  }
}

function lookupKey(typeName: string): string {
  return joinNamespace(typeName).toLowerCase();
}

function layoutOf(declaration: DataTypeDeclaration): TypeLayout {
  const bitSize = bitSizeOf(declaration);
  const target = joinNamespace(declaration.type);
  const isReference = declaration.name.startsWith(referencePrefix);
  if (isReference || declaration.name.startsWith(pointerPrefix)) {
    return { kind: LayoutKind.pointer, bitSize, target, reference: isReference };
  }

  if (declaration.arrayInfos.length > 0) {
    return arrayLayout(declaration, bitSize, target);
  }

  const members = declaration.subItems.filter(isPlaced).map(memberOf);
  if (members.length > 0) {
    const isUnion = members.length > 1 && members.every((member) => member.bitOffset === 0);
    return { kind: isUnion ? LayoutKind.union : LayoutKind.struct, bitSize, members };
  }

  if (target !== "") {
    return { kind: LayoutKind.alias, bitSize, baseType: target };
  }

  return stringLayout(declaration, bitSize) ?? { kind: LayoutKind.opaque, bitSize };
}

function arrayLayout(declaration: DataTypeDeclaration, bitSize: number, elementType: string): TypeLayout {
  const dimensions = declaration.arrayInfos.map(({ startIndex, length }) => ({ lower: startIndex, length }));
  const count = dimensions.reduce((product, { length }) => product * length, 1);
  return { kind: LayoutKind.array, bitSize, elementType, elementBitSize: bitSize / count, dimensions };
}

function stringLayout(declaration: DataTypeDeclaration, bitSize: number): TypeLayout | undefined {
  if (declaration.adsDataType === ADS.ADS_DATA_TYPES.ADST_WSTRING) {
    const length = declaration.size / 2 - 1;
    return { kind: LayoutKind.string, bitSize, length, encoding: StringEncoding.utf16 };
  }

  if (declaration.adsDataType !== ADS.ADS_DATA_TYPES.ADST_STRING) {
    return undefined;
  }

  const encoding = isUtf8(declaration) ? StringEncoding.utf8 : StringEncoding.windows1252;
  return { kind: LayoutKind.string, bitSize, length: declaration.size - 1, encoding };
}

/** Whether `declaration` carries `{attribute 'TcEncoding' := 'UTF-8'}`, in any case. */
function isUtf8(declaration: DataTypeDeclaration): boolean {
  return declaration.attributes.some(({ name, value }) => name === encodingPragma && value.toUpperCase() === "UTF-8");
}

/** False for a static member or a property, which take no place in the instance. */
function isPlaced(member: DataTypeDeclaration): boolean {
  return (member.flags & (flags.Static | flags.PropItem)) === 0;
}

/** The row of `member`; a `STRING` member whose `TcEncoding` pragma says UTF-8 carries that encoding. */
function memberOf(member: DataTypeDeclaration): LayoutMember {
  const scale = hasBitValues(member) ? 1 : BITS_PER_BYTE;
  const row = {
    name: member.name,
    bitOffset: member.offset * scale,
    bitSize: bitSizeOf(member),
    type: joinNamespace(member.type),
  };
  if (member.adsDataType !== ADS.ADS_DATA_TYPES.ADST_STRING || !isUtf8(member)) {
    return row;
  }

  return { ...row, encoding: StringEncoding.utf8 };
}

function bitSizeOf(declaration: DataTypeDeclaration): number {
  return hasBitValues(declaration) ? declaration.size : declaration.size * BITS_PER_BYTE;
}

/** True when the PLC gives the declaration's size and offset in bits rather than bytes. */
function hasBitValues(declaration: DataTypeDeclaration): boolean {
  return (declaration.flags & flags.BitValues) !== 0;
}
