import { PLC } from "@plc";

import { entryOf } from "./entry-of.ts";
import type { TableEntry } from "./table-entry.ts";

const main = PLC.MAIN;
const globals = PLC.TestGlobals;
const standard = globals.TestStandardDatatypes;
const long = globals.TestLongDatatypes;
const subranges = globals.TestSubranges;
const strings = globals.TestStrings;
const arrays = globals.TestArrays;

/** Every integer type by width, then the subranges. */
export const integerRows: readonly TableEntry[] = [
  standard.TestSINT,
  standard.TestINT,
  standard.TestDINT,
  long.TestLINT,
  standard.TestUSINT,
  standard.TestUINT,
  standard.TestUDINT,
  long.TestULINT,
  standard.TestBYTE,
  standard.TestWORD,
  standard.TestDWORD,
  long.TestLWORD,
  subranges.Percent,
  subranges.Gear,
  subranges.Offset,
  subranges.Level,
  subranges.Ticks,
  main.Counter,
].map(entryOf);

export const floatRows: readonly TableEntry[] = [
  standard.TestREAL,
  standard.TestLREAL,
  globals.TestAliases.Speed,
  main.Speed,
].map(entryOf);

export const booleanRows: readonly TableEntry[] = [
  standard.TestBOOL,
  standard.TestBIT,
  main.Enabled,
].map(entryOf);

/** Durations, times of day, dates, then dates with a time, each 32-bit type before its 64-bit one. */
export const timeRows: readonly TableEntry[] = [
  standard.TestTIME,
  long.TestLTIME,
  main.Uptime,
  standard.TestTOD,
  long.TestLTOD,
  standard.TestDATE,
  long.TestLDATE,
  standard.TestDT,
  long.TestLDT,
].map(entryOf);

/** The default length, each `STRING(n)`, the aliases and the UTF-8 member. */
export const stringRows: readonly TableEntry[] = [
  standard.TestSTRING,
  strings.DefaultLength,
  strings.Length1,
  strings.Length10,
  strings.Length81,
  strings.Length255,
  strings.Length1000,
  globals.TestAliases.Name,
  strings.Utf8Alias,
  strings.Utf8Member,
  main.Label,
].map(entryOf);

export const enumRows: readonly TableEntry[] = [
  globals.TestColor,
  globals.TestDirection,
  globals.TestMode,
  globals.TestSampleInstance,
  globals.TestLargeCode,
  main.Mode,
  main.Direction,
].map(entryOf);

/** Nesting, inheritance, packing, arrays and pointers inside, a member named like the node API, bits, a union and a function block. */
export const structRows: readonly TableEntry[] = [
  globals.TestComponentA,
  globals.TestComponentB,
  globals.TestComponentC,
  main.Recipe,
  globals.TestComponentE,
  globals.TestComponentF,
  globals.TestPacked,
  globals.TestShadowedNames,
  globals.TestBits,
  main.Bits,
  globals.TestUnion,
  main.LinearAxis,
].map(entryOf);

/** Each shape, then arrays of strings, bits, structs and unions. */
export const arrayRows: readonly TableEntry[] = [
  globals.TestComponentD.TestArrayDINT,
  globals.TestAliases.Speeds,
  arrays.Negative,
  globals.TestAliases.Position,
  main.Matrix,
  arrays.Grid,
  arrays.Nested,
  arrays.NestedOffset,
  arrays.Strings,
  arrays.Bools,
  arrays.BoolGrid,
  arrays.Structs,
  main.Registers,
].map(entryOf);

export const pointerRows: readonly TableEntry[] = [
  main.CyclePointer,
  main.RecipePointer,
  main.CycleReference,
  main.ComponentReference,
].map(entryOf);
