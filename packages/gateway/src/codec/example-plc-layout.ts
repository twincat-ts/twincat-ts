import {
  type ArrayDimension,
  type LayoutEntry,
  LayoutKind,
  type LayoutMember,
  type ProgramLayout,
  StringEncoding,
} from "@twincat-ts/protocol";

const hash = "0000000000000000";

/** One member row: name, type, bit size, bit offset. */
type Row = readonly [name: string, type: string, bitSize: number, bitOffset: number];

function rows(members: readonly Row[]): LayoutMember[] {
  return members.map(([name, type, bitSize, bitOffset]) => ({ name, type, bitSize, bitOffset }));
}

function struct(bitSize: number, members: readonly Row[]): LayoutEntry {
  return { kind: LayoutKind.struct, bitSize, members: rows(members), hash };
}

function union(bitSize: number, members: readonly Row[]): LayoutEntry {
  return { kind: LayoutKind.union, bitSize, members: rows(members), hash };
}

function array(elementType: string, elementBitSize: number, ...bounds: [lower: number, length: number][]): LayoutEntry {
  const dimensions: ArrayDimension[] = bounds.map(([lower, length]) => ({ lower, length }));
  const count = dimensions.reduce((total, dimension) => total * dimension.length, 1);
  return { kind: LayoutKind.array, bitSize: count * elementBitSize, elementType, elementBitSize, dimensions, hash };
}

function alias(baseType: string, bitSize: number): LayoutEntry {
  return { kind: LayoutKind.alias, bitSize, baseType, hash };
}

function string(length: number, encoding: StringEncoding = StringEncoding.windows1252): LayoutEntry {
  const bitSize = (encoding === StringEncoding.utf16 ? 16 : 8) * (length + 1);
  return { kind: LayoutKind.string, bitSize, length, encoding, hash };
}

function pointer(target: string, reference: boolean): LayoutEntry {
  return { kind: LayoutKind.pointer, bitSize: 64, target, reference, hash };
}

/** The example PLC's layout table, hand-written from the offsets its `.tmc` gives. */
export const examplePlcLayout: ProgramLayout = {
  types: {
    ST_StandardDatatypes: struct(1152, [
      ["TestBOOL", "BOOL", 8, 0],
      ["TestBYTE", "BYTE", 8, 8],
      ["TestWORD", "WORD", 16, 16],
      ["TestDWORD", "DWORD", 32, 32],
      ["TestSINT", "SINT", 8, 64],
      ["TestUSINT", "USINT", 8, 72],
      ["TestINT", "INT", 16, 80],
      ["TestUINT", "UINT", 16, 96],
      ["TestDINT", "DINT", 32, 128],
      ["TestUDINT", "UDINT", 32, 160],
      ["TestREAL", "REAL", 32, 192],
      ["TestLREAL", "LREAL", 64, 256],
      ["TestSTRING", "STRING(80)", 648, 320],
      ["TestTIME", "TIME", 32, 992],
      ["TestTOD", "TIME_OF_DAY", 32, 1024],
      ["TestDATE", "DATE", 32, 1056],
      ["TestDT", "DATE_AND_TIME", 32, 1088],
      ["TestBIT", "BIT", 1, 1120],
    ]),
    ST_LongDatatypes: struct(448, [
      ["TestLINT", "LINT", 64, 0],
      ["TestULINT", "ULINT", 64, 64],
      ["TestLWORD", "LWORD", 64, 128],
      ["TestLTIME", "LTIME", 64, 192],
      ["TestLDATE", "LDATE", 64, 256],
      ["TestLDT", "LDATE_AND_TIME", 64, 320],
      ["TestLTOD", "LTIME_OF_DAY", 64, 384],
    ]),
    ST_Strings: struct(11464, [
      ["Length1", "STRING(1)", 16, 0],
      ["Length10", "STRING(10)", 88, 16],
      ["Length81", "STRING(81)", 656, 104],
      ["Length255", "STRING(255)", 2048, 760],
      ["Length1000", "STRING(1000)", 8008, 2808],
      ["DefaultLength", "STRING(80)", 648, 10816],
    ]),
    ST_Bits: struct(48, [
      ["Bit0", "BIT", 1, 0],
      ["Bit1", "BIT", 1, 1],
      ["Bit2", "BIT", 1, 2],
      ["Bit3", "BIT", 1, 3],
      ["Bit4", "BIT", 1, 4],
      ["Bit5", "BIT", 1, 5],
      ["Bit6", "BIT", 1, 6],
      ["Bit7", "BIT", 1, 7],
      ["Bit8", "BIT", 1, 8],
      ["Bit9", "BIT", 1, 9],
      ["Separator", "BYTE", 8, 16],
      ["Bit10", "BIT", 1, 24],
      ["Bit11", "BIT", 1, 25],
      ["Bit12", "BIT", 1, 26],
      ["Flag", "BOOL", 8, 32],
      ["Bit13", "BIT", 1, 40],
    ]),
    ST_Arrays: struct(2016, [
      ["Bools", "ARRAY [0..9] OF BOOL", 80, 0],
      ["Strings", "ARRAY [0..3] OF STRING(20)", 672, 80],
      ["Nested", "ARRAY [0..2] OF ARRAY [0..3] OF INT", 192, 752],
      ["NestedOffset", "ARRAY [-1..1] OF ARRAY [1..2] OF WORD", 96, 944],
      ["Negative", "ARRAY [-5..5] OF DINT", 352, 1056],
      ["Grid", "ARRAY [1..2,-1..1,3..4] OF INT", 192, 1408],
      ["BoolGrid", "ARRAY [1..3,1..3] OF BOOL", 72, 1600],
      ["Structs", "ARRAY [-2..2] OF ST_ComponentA", 320, 1696],
    ]),
    ST_ComponentA: struct(64, [
      ["TestBOOL", "BOOL", 8, 0],
      ["TestREAL", "REAL", 32, 32],
    ]),
    ST_ComponentB: struct(128, [
      ["bActive", "BOOL", 8, 0],
      ["stSub", "ST_ComponentA", 64, 32],
      ["fActualSpeed", "REAL", 32, 96],
    ]),
    ST_ComponentC: struct(384, [
      ["TestBOOL", "BOOL", 8, 0],
      ["TestREAL", "REAL", 32, 32],
      ["TestA", "INT", 16, 64],
      ["TestB", "ULINT", 64, 128],
      ["TestC", "BOOL", 8, 192],
      ["TestD", "ST_ComponentB", 128, 224],
    ]),
    ST_ComponentD: struct(384, [
      ["TestINT", "INT", 16, 0],
      ["TestLREAL", "LREAL", 64, 64],
      ["TestArrayDINT", "ARRAY [0..6] OF DINT", 224, 128],
    ]),
    ST_ComponentE: struct(1152, [
      ["StructArray1D", "ARRAY [0..2] OF ST_ComponentA", 192, 0],
      ["StructArray1D_StartNDX3", "ARRAY [3..5] OF ST_ComponentA", 192, 192],
      ["StructArray2D", "ARRAY [0..2,0..3] OF ST_ComponentA", 768, 384],
    ]),
    ST_ComponentF: struct(128, [
      ["PointerToStruct", "POINTER TO ST_ComponentB", 64, 0],
      ["ReferenceToStruct", "REFERENCE TO ST_ComponentB", 64, 64],
    ]),
    ST_Packed: struct(184, [
      ["Flag", "BOOL", 8, 0],
      ["Count", "DWORD", 32, 8],
      ["Length", "LREAL", 64, 40],
      ["Code", "WORD", 16, 104],
      ["Nested", "ST_ComponentA", 64, 120],
    ]),
    U_Register: union(32, [
      ["Raw", "DWORD", 32, 0],
      ["Value", "REAL", 32, 0],
      ["Bytes", "ARRAY [0..3] OF BYTE", 32, 0],
      ["Words", "ARRAY [0..1] OF WORD", 32, 0],
      ["Low", "WORD", 16, 0],
    ]),
    ST_Aliases: struct(768, [
      ["Speed", "T_Speed", 64, 0],
      ["Name", "T_Name", 264, 64],
      ["Position", "T_Vector3", 192, 384],
      ["Speeds", "ARRAY [1..3] OF T_Speed", 192, 576],
    ]),
    ST_Subranges: struct(96, [
      ["Percent", "T_Percent", 16, 0],
      ["Gear", "USINT (1..6)", 8, 16],
      ["Offset", "SINT (-10..10)", 8, 24],
      ["Level", "DINT (-100000..100000)", 32, 32],
      ["Ticks", "UDINT (0..4000000000)", 32, 64],
    ]),
    ST_ShadowedNames: struct(64, [
      ["value", "DINT", 32, 0],
      ["Count", "UINT", 16, 32],
    ]),
    FB_Axis: struct(9152, [["Axis", "AXIS_REF", 9088, 64]]),
    FB_LinearAxis: struct(9536, [
      ["Axis", "AXIS_REF", 9088, 64],
      ["Enable", "BOOL", 8, 9152],
      ["Velocity", "T_Speed", 64, 9216],
      ["Busy", "BOOL", 8, 9280],
      ["Position", "LREAL", 64, 9344],
      ["Mode", "E_Mode", 8, 9408],
      ["Cycles", "ULINT", 64, 9472],
    ]),
    // Two of AXIS_REF's members, with their library structs opaque; the leading 64 bits are its FB header.
    AXIS_REF: struct(9088, [
      ["PlcToNc", "PLCTONC_AXIS_REF", 1024, 64],
      ["NcToPlc", "NCTOPLC_AXIS_REF", 2048, 1088],
    ]),
    PLCTONC_AXIS_REF: { kind: LayoutKind.opaque, bitSize: 1024, hash },
    NCTOPLC_AXIS_REF: { kind: LayoutKind.opaque, bitSize: 2048, hash },
    "STRING(1)": string(1),
    "STRING(10)": string(10),
    "STRING(20)": string(20),
    "STRING(32)": string(32),
    "STRING(40)": string(40),
    "STRING(80)": string(80),
    "STRING(81)": string(81),
    "STRING(255)": string(255),
    "STRING(1000)": string(1000),
    "ARRAY [0..9] OF BOOL": array("BOOL", 8, [0, 10]),
    "ARRAY [0..3] OF STRING(20)": array("STRING(20)", 168, [0, 4]),
    "ARRAY [0..2] OF ARRAY [0..3] OF INT": array("ARRAY [0..3] OF INT", 64, [0, 3]),
    "ARRAY [0..3] OF INT": array("INT", 16, [0, 4]),
    "ARRAY [-1..1] OF ARRAY [1..2] OF WORD": array("ARRAY [1..2] OF WORD", 32, [-1, 3]),
    "ARRAY [1..2] OF WORD": array("WORD", 16, [1, 2]),
    "ARRAY [-5..5] OF DINT": array("DINT", 32, [-5, 11]),
    "ARRAY [1..2,-1..1,3..4] OF INT": array("INT", 16, [1, 2], [-1, 3], [3, 2]),
    "ARRAY [1..3,1..3] OF BOOL": array("BOOL", 8, [1, 3], [1, 3]),
    "ARRAY [-2..2] OF ST_ComponentA": array("ST_ComponentA", 64, [-2, 5]),
    "ARRAY [0..6] OF DINT": array("DINT", 32, [0, 7]),
    "ARRAY [0..2] OF ST_ComponentA": array("ST_ComponentA", 64, [0, 3]),
    "ARRAY [3..5] OF ST_ComponentA": array("ST_ComponentA", 64, [3, 3]),
    "ARRAY [0..2,0..3] OF ST_ComponentA": array("ST_ComponentA", 64, [0, 3], [0, 4]),
    "ARRAY [0..3] OF BYTE": array("BYTE", 8, [0, 4]),
    "ARRAY [0..1] OF WORD": array("WORD", 16, [0, 2]),
    "ARRAY [0..2] OF LREAL": array("LREAL", 64, [0, 3]),
    "ARRAY [1..3] OF T_Speed": array("T_Speed", 64, [1, 3]),
    "ARRAY [0..1] OF U_Register": array("U_Register", 32, [0, 2]),
    "ARRAY [1..3,1..3] OF LREAL": array("LREAL", 64, [1, 3], [1, 3]),
    "POINTER TO ST_ComponentB": pointer("ST_ComponentB", false),
    "REFERENCE TO ST_ComponentB": pointer("ST_ComponentB", true),
    "POINTER TO UDINT": pointer("UDINT", false),
    "POINTER TO ST_ComponentD": pointer("ST_ComponentD", false),
    "REFERENCE TO UDINT": pointer("UDINT", true),
    T_Speed: alias("LREAL", 64),
    T_Name: alias("STRING(32)", 264),
    T_Vector3: alias("ARRAY [0..2] OF LREAL", 192),
    T_Percent: alias("INT", 16),
    "USINT (1..6)": alias("USINT", 8),
    "SINT (-10..10)": alias("SINT", 8),
    "DINT (-100000..100000)": alias("DINT", 32),
    "UDINT (0..4000000000)": alias("UDINT", 32),
    E_Color: alias("INT", 16),
    E_Direction: alias("SINT", 8),
    E_Mode: alias("BYTE", 8),
    E_ChooseSampleInstance: alias("UDINT", 32),
    E_LargeCode: alias("LINT", 64),
  },
  symbols: {
    "MAIN.X": "FB_Axis",
    "MAIN.MyNewTest17": "UDINT",
    "MAIN.i": "UDINT",
    "MAIN.LinearAxis": "FB_LinearAxis",
    "MAIN.Enabled": "BOOL",
    "MAIN.Speed": "T_Speed",
    "MAIN.Label": "STRING(40)",
    "MAIN.Counter": "LINT",
    "MAIN.Uptime": "LTIME",
    "MAIN.Mode": "E_Mode",
    "MAIN.Direction": "E_Direction",
    "MAIN.Registers": "ARRAY [0..1] OF U_Register",
    "MAIN.Matrix": "ARRAY [1..3,1..3] OF LREAL",
    "MAIN.Recipe": "ST_ComponentD",
    "MAIN.Bits": "ST_Bits",
    "MAIN.CyclePointer": "POINTER TO UDINT",
    "MAIN.RecipePointer": "POINTER TO ST_ComponentD",
    "MAIN.CycleReference": "REFERENCE TO UDINT",
    "MAIN.ComponentReference": "REFERENCE TO ST_ComponentB",
    "TestGlobals.TestComponentA": "ST_ComponentA",
    "TestGlobals.TestComponentB": "ST_ComponentB",
    "TestGlobals.TestComponentC": "ST_ComponentC",
    "TestGlobals.TestComponentD": "ST_ComponentD",
    "TestGlobals.TestComponentE": "ST_ComponentE",
    "TestGlobals.TestComponentF": "ST_ComponentF",
    "TestGlobals.TestStandardDatatypes": "ST_StandardDatatypes",
    "TestGlobals.TestUnion": "U_Register",
    "TestGlobals.TestBits": "ST_Bits",
    "TestGlobals.TestLongDatatypes": "ST_LongDatatypes",
    "TestGlobals.TestStrings": "ST_Strings",
    "TestGlobals.TestPacked": "ST_Packed",
    "TestGlobals.TestAliases": "ST_Aliases",
    "TestGlobals.TestSubranges": "ST_Subranges",
    "TestGlobals.TestArrays": "ST_Arrays",
    "TestGlobals.TestShadowedNames": "ST_ShadowedNames",
    "TestGlobals.lastUpdate": "DINT",
    "TestGlobals.TestColor": "E_Color",
    "TestGlobals.TestDirection": "E_Direction",
    "TestGlobals.TestMode": "E_Mode",
    "TestGlobals.TestSampleInstance": "E_ChooseSampleInstance",
    "TestGlobals.TestLargeCode": "E_LargeCode",
  },
};
