# Example

A TwinCAT PLC project with one variable of every type that twincat-ts supports, and a page that shows them all live and writes them back.

> twincat-ts is an independent community project. It is not affiliated with, endorsed by, or supported by Beckhoff Automation. TwinCAT® is a registered trademark of Beckhoff Automation GmbH.

| Folder | Holds |
|---|---|
| [`plc/`](plc) | `Example.sln`, a TwinCAT solution with one PLC project, `ExamplePlc` |
| [`hmi/`](hmi) | The page, and the types generated from the PLC project |
| [`scripts/`](scripts) | Tools for working on twincat-ts itself. You don't need them |

**[Run the example](../docs/example.md)** has the steps.

## Copying from it

* **`hmi/src/main.tsx`** connects the page.
* **`hmi/vite.config.ts`** regenerates the types on each PLC build.
* **`hmi/src/components/field-components.tsx`** plugs [shadcn](https://ui.shadcn.com) components into the fields of `@twincat-ts/react-ui`. shadcn is this page's choice. Any component library works, or none.
* **`hmi/src/live-table/rows/symbols.ts`** lists the symbols the table shows. Add a line to show another one.

`plc/ExamplePlc/ExamplePlc.tmc` is committed, so generating the types needs no TwinCAT.

<details>
<summary>Which symbol covers which PLC type</summary>

| Case | Type | Symbol |
|---|---|---|
| Integers (`SINT`…`UDINT`, `BYTE`, `WORD`, `DWORD`) | `ST_StandardDatatypes` | `TestGlobals.TestStandardDatatypes.TestSINT` … `.TestDWORD` |
| `LINT` | `ST_LongDatatypes`, `E_LargeCode` | `TestGlobals.TestLongDatatypes.TestLINT`, `MAIN.Counter` |
| `ULINT` | `ST_LongDatatypes`, `ST_ComponentC` | `TestGlobals.TestLongDatatypes.TestULINT`, `TestGlobals.TestComponentC.TestB`, `MAIN.LinearAxis.Cycles` |
| `LWORD` | `ST_LongDatatypes` | `TestGlobals.TestLongDatatypes.TestLWORD` |
| `LTIME` | `ST_LongDatatypes` | `TestGlobals.TestLongDatatypes.TestLTIME`, `MAIN.Uptime` |
| `LDATE` | `ST_LongDatatypes` | `TestGlobals.TestLongDatatypes.TestLDATE` |
| `LDT` | `ST_LongDatatypes` | `TestGlobals.TestLongDatatypes.TestLDT` |
| `LTOD` | `ST_LongDatatypes` | `TestGlobals.TestLongDatatypes.TestLTOD` |
| 32-bit time and date (`TIME`, `TOD`, `DATE`, `DT`) | `ST_StandardDatatypes` | `TestGlobals.TestStandardDatatypes.TestTIME` … `.TestDT` |
| `REAL`, `LREAL` | `ST_StandardDatatypes` | `TestGlobals.TestStandardDatatypes.TestREAL`, `.TestLREAL` |
| `STRING` (default length 80) | `ST_StandardDatatypes`, `ST_Strings` | `TestGlobals.TestStandardDatatypes.TestSTRING`, `TestGlobals.TestStrings.DefaultLength` |
| `STRING(n)` other than 80 | `ST_Strings`, `T_Name` | `TestGlobals.TestStrings.Length1` … `.Length1000`, `TestGlobals.TestAliases.Name`, `MAIN.Label` |
| `STRING(n)` with `TcEncoding` on an alias type, which TwinCAT ignores: Windows-1252, start value `'é€'` stored as `E9 80` | `T_Utf8Name` | `TestGlobals.TestStrings.Utf8Alias` |
| `STRING(n)` in UTF-8, pragma on a member: start value `'é€'` written as the escaped bytes `C3 A9 E2 82 AC`, since literals compile as Windows-1252 | `ST_Strings` | `TestGlobals.TestStrings.Utf8Member` |
| `BOOL` | `ST_StandardDatatypes` | `TestGlobals.TestStandardDatatypes.TestBOOL`, `MAIN.Enabled` |
| `BIT`, single | `ST_StandardDatatypes` | `TestGlobals.TestStandardDatatypes.TestBIT` |
| Several adjacent `BIT`s | `ST_Bits` | `TestGlobals.TestBits.Bit0` … `.Bit13`, `MAIN.Bits` |
| Arrays, zero lower bound | `ST_ComponentD`, `ST_ComponentE` | `TestGlobals.TestComponentD.TestArrayDINT`, `TestGlobals.TestComponentE.StructArray1D` |
| Arrays, multi-dimensional | `ST_ComponentE`, `ST_Arrays` | `TestGlobals.TestComponentE.StructArray2D`, `TestGlobals.TestArrays.Grid`, `MAIN.Matrix` |
| Arrays of arrays | `ST_Arrays` | `TestGlobals.TestArrays.Nested`, `TestGlobals.TestArrays.NestedOffset` |
| Arrays of strings | `ST_Arrays` | `TestGlobals.TestArrays.Strings` |
| Arrays of `BOOL` | `ST_Arrays` | `TestGlobals.TestArrays.Bools`, `TestGlobals.TestArrays.BoolGrid` |
| Arrays of structs and unions | `ST_ComponentE`, `ST_Arrays` | `TestGlobals.TestComponentE.StructArray1D`, `TestGlobals.TestArrays.Structs`, `MAIN.Registers` |
| Positive non-zero lower bound | `ST_ComponentE` | `TestGlobals.TestComponentE.StructArray1D_StartNDX3` |
| Negative lower bound | `ST_Arrays` | `TestGlobals.TestArrays.Negative`, `TestGlobals.TestArrays.Structs` |
| Multi-dimensional non-zero lower bounds | `ST_Arrays` | `TestGlobals.TestArrays.Grid`, `TestGlobals.TestArrays.NestedOffset`, `MAIN.Matrix` |
| Enum, default `INT` base | `E_Color` | `TestGlobals.TestColor` |
| Enum, `SINT` base with a negative value | `E_Direction` | `TestGlobals.TestDirection`, `MAIN.Direction` |
| Enum, `BYTE` base | `E_Mode` | `TestGlobals.TestMode`, `MAIN.Mode`, `MAIN.LinearAxis.Mode` |
| Enum, `UDINT` base with implicit values (the design's example) | `E_ChooseSampleInstance` | `TestGlobals.TestSampleInstance` |
| Enum, `LINT` base with values above 2^53 | `E_LargeCode` | `TestGlobals.TestLargeCode` |
| `UNION` | `U_Register` | `TestGlobals.TestUnion`, `MAIN.Registers` |
| `{attribute 'pack_mode'}` | `ST_Packed` | `TestGlobals.TestPacked` |
| Struct padding and nesting | `ST_ComponentA`, `ST_ComponentB` | `TestGlobals.TestComponentA`, `TestGlobals.TestComponentB.stSub` |
| Struct `EXTENDS` | `ST_ComponentC` | `TestGlobals.TestComponentC` |
| FB instance | `FB_Axis` | `MAIN.X` |
| FB instance with `EXTENDS` | `FB_LinearAxis` | `MAIN.LinearAxis` (inherits `MAIN.LinearAxis.Axis`) |
| Library type (`AXIS_REF` from `Tc2_MC2`) | `FB_Axis`, `AXIS_REF` | `MAIN.X.Axis`, `MAIN.LinearAxis.Axis` |
| `ALIAS` of a scalar | `T_Speed` | `TestGlobals.TestAliases.Speed`, `MAIN.Speed`, `MAIN.LinearAxis.Velocity` |
| `ALIAS` of a string | `T_Name` | `TestGlobals.TestAliases.Name` |
| `ALIAS` of an array | `T_Vector3` | `TestGlobals.TestAliases.Position` |
| Array of an alias | `ST_Aliases` | `TestGlobals.TestAliases.Speeds` |
| Subrange, alias | `T_Percent` | `TestGlobals.TestSubranges.Percent` |
| Subrange, inline | `ST_Subranges` | `TestGlobals.TestSubranges.Gear` … `.Ticks` |
| Member named like a node API property (`value`) | `ST_ShadowedNames` | `TestGlobals.TestShadowedNames.value` |
| Top-level GVL variable named like a node API property (`lastUpdate`) | `DINT` | `TestGlobals.lastUpdate` |
| `POINTER TO`, `REFERENCE TO` as struct members, unset | `ST_ComponentF` | `TestGlobals.TestComponentF` |
| `REFERENCE TO` set and unset while the PLC runs: write `TRUE` to set it to `TestGlobals.TestComponentB`, `FALSE` to unset it | `BOOL` | `MAIN.SetReference` |
| `POINTER TO` a scalar, set | `MAIN` (targets `MAIN.i`) | `MAIN.CyclePointer` |
| `POINTER TO` a struct, set | `MAIN` (targets `MAIN.Recipe`, `ST_ComponentD`) | `MAIN.RecipePointer` |
| `REFERENCE TO` a scalar, set | `MAIN` (targets `MAIN.i`) | `MAIN.CycleReference` |
| `REFERENCE TO` a struct, set | `MAIN` (targets `TestGlobals.TestComponentB`, `ST_ComponentB`) | `MAIN.ComponentReference` |
| More program variables alongside the GVL | `MAIN` | `MAIN.Enabled` … `MAIN.Bits` |
| Pragma on a type, valued | `ST_StandardDatatypes` (the fixed `'Super cool'` pragma), every new type | `TestGlobals.TestStandardDatatypes` |
| Pragma on a type, flag-only | `ST_LongDatatypes`, `FB_LinearAxis`, every `E_*` | `TestGlobals.TestLongDatatypes`, `MAIN.LinearAxis` |
| Pragma on a member, valued | `ST_StandardDatatypes`, `ST_ComponentA`, every new struct, union and FB | `TestGlobals.TestStandardDatatypes.TestBYTE`, `TestGlobals.TestPacked`, `MAIN.LinearAxis` |
| Pragma on a member, flag-only | `ST_StandardDatatypes`, every new struct, union and FB | `TestGlobals.TestStandardDatatypes.TestBOOL`, `TestGlobals.TestUnion`, `MAIN.Enabled` |
| Comment on a type | `ST_StandardDatatypes`, every new type | `TestGlobals.TestStandardDatatypes` |
| Comment on a member | `ST_StandardDatatypes`, every new struct, union, FB and enum | `TestGlobals.TestStandardDatatypes.TestBOOL`, `MAIN.LinearAxis` |

</details>
