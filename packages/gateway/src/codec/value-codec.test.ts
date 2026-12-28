import { LayoutKind, type LayoutMember, type ProgramLayout, StringEncoding } from "@twincat-ts/protocol";
import { describe, expect, it } from "vitest";

import { CodecError } from "./base-coders.ts";
import { LayoutTable } from "./layout-table.ts";
import { examplePlcLayout } from "./example-plc-layout.ts";
import { type PlcObject, type PlcValue, ValueCodec } from "./value-codec.ts";

const codec = new ValueCodec(new LayoutTable(examplePlcLayout));

/** `size` zero bytes, filled in by `fill` through a view. */
function bytes(size: number, fill: (view: DataView) => void = () => undefined): Uint8Array {
  const buffer = new Uint8Array(size);
  fill(new DataView(buffer.buffer));
  return buffer;
}

/** Writes `text` as single-byte characters at `offset`. */
function ascii(view: DataView, offset: number, text: string): void {
  for (let index = 0; index < text.length; index++) {
    view.setUint8(offset + index, text.charCodeAt(index));
  }
}

/** The eight bytes of a 64-bit integer. */
function int64(value: bigint): Uint8Array {
  return bytes(8, (view) => {
    view.setBigUint64(0, BigInt.asUintN(64, value), true);
  });
}

/** `size` bytes holding `value` as single-byte characters, zero-filled. */
function text(size: number, value: string): Uint8Array {
  return bytes(size, (view) => {
    ascii(view, 0, value);
  });
}

/** A `U_Register` value: every member decoded from the same four bytes. */
function registerOf(raw: number): PlcObject {
  const view = new DataView(new ArrayBuffer(4));
  view.setUint32(0, raw, true);
  return {
    Raw: raw,
    Value: view.getFloat32(0, true),
    Bytes: [0, 1, 2, 3].map((index) => view.getUint8(index)),
    Words: [view.getUint16(0, true), view.getUint16(2, true)],
    Low: view.getUint16(0, true),
  };
}

/** The value decoding the encoded `value` gives back. */
function roundTrip(path: string, value: PlcValue): PlcValue {
  const written = codec.encode(path, value);
  return codec.decode(written.path, written.bytes);
}

const standardBytes = bytes(144, (view) => {
  view.setUint8(0, 1);
  view.setUint8(1, 0xab);
  view.setUint16(2, 0xbeef, true);
  view.setUint32(4, 0xdeadbeef, true);
  view.setInt8(8, -5);
  view.setUint8(9, 200);
  view.setInt16(10, -1234, true);
  view.setUint16(12, 54321, true);
  view.setInt32(16, 0x12345678, true);
  view.setUint32(20, 4_000_000_000, true);
  view.setFloat32(24, 1.5, true);
  view.setFloat64(32, 0.1, true);
  ascii(view, 40, "Super cool");
  view.setUint32(124, 1500, true);
  view.setUint32(128, 3_600_000, true);
  view.setUint32(132, 1_699_920_000, true);
  view.setUint32(136, 1_700_000_000, true);
  view.setUint8(140, 1);
});

const standard: PlcObject = {
  TestBOOL: true,
  TestBYTE: 0xab,
  TestWORD: 0xbeef,
  TestDWORD: 0xdeadbeef,
  TestSINT: -5,
  TestUSINT: 200,
  TestINT: -1234,
  TestUINT: 54321,
  TestDINT: 0x12345678,
  TestUDINT: 4_000_000_000,
  TestREAL: 1.5,
  TestLREAL: 0.1,
  TestSTRING: "Super cool",
  TestTIME: 1500,
  TestTOD: 3_600_000,
  TestDATE: 1_699_920_000,
  TestDT: 1_700_000_000,
  TestBIT: true,
};

const longBytes = bytes(56, (view) => {
  view.setBigInt64(0, -(2n ** 63n), true);
  view.setBigUint64(8, 2n ** 64n - 1n, true);
  view.setBigUint64(16, 0x0123456789abcdefn, true);
  view.setBigUint64(24, 1_500_000_000n, true);
  view.setBigUint64(32, 1_699_920_000_000_000_000n, true);
  view.setBigUint64(40, 1_700_000_000_123_456_789n, true);
  view.setBigUint64(48, 3_600_000_000_001n, true);
});

const long: PlcObject = {
  TestLINT: -(2n ** 63n),
  TestULINT: 2n ** 64n - 1n,
  TestLWORD: 0x0123456789abcdefn,
  TestLTIME: 1_500_000_000n,
  TestLDATE: 1_699_920_000_000_000_000n,
  TestLDT: 1_700_000_000_123_456_789n,
  TestLTOD: 3_600_000_000_001n,
};

const bitBytes = Uint8Array.of(0b1000_0001, 0b10, 0x5a, 0b101, 1, 1);

const bits: PlcObject = {
  ...Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`Bit${String(index)}`, [0, 7, 9].includes(index)])),
  Separator: 0x5a,
  Bit10: true,
  Bit11: false,
  Bit12: true,
  Flag: true,
  Bit13: true,
};

const componentA = (flag: boolean, real: number): PlcObject => ({ TestBOOL: flag, TestREAL: real });
const componentB: PlcObject = { bActive: true, stSub: componentA(true, 2.5), fActualSpeed: -0.75 };

const componentBBytes = bytes(16, (view) => {
  view.setUint8(0, 1);
  view.setUint8(4, 1);
  view.setFloat32(8, 2.5, true);
  view.setFloat32(12, -0.75, true);
});

describe("ValueCodec.decode", () => {
  it("decodes every standard datatype at its offset", () => {
    expect([...standardBytes.subarray(16, 20)]).toEqual([0x78, 0x56, 0x34, 0x12]);
    expect(codec.decode("TestGlobals.TestStandardDatatypes", standardBytes)).toEqual(standard);
  });

  it("decodes every 64-bit type as bigint, LDATE, LDT and LTOD included", () => {
    expect(codec.decode("TestGlobals.TestLongDatatypes", longBytes)).toEqual(long);
    expect(codec.decode("MAIN.Counter", int64(-2n))).toBe(-2n);
    expect(codec.decode("MAIN.Uptime", int64(5n))).toBe(5n);
  });

  it("decodes adjacent BITs from shared bytes, and a BOOL as a whole byte", () => {
    expect(codec.decode("TestGlobals.TestBits", bitBytes)).toEqual(bits);
    expect(codec.decode("MAIN.Bits", bitBytes)).toEqual(bits);
  });

  it("decodes a lone BIT from its own byte", () => {
    expect(codec.decode("TestGlobals.TestBits.Bit8", Uint8Array.of(1))).toBe(true);
    expect(codec.decode("TestGlobals.TestStandardDatatypes.TestBIT", Uint8Array.of(0))).toBe(false);
  });

  it("decodes struct padding, nesting and EXTENDS at the .tmc's offsets", () => {
    const componentCBytes = bytes(48, (view) => {
      view.setFloat32(4, 0.5, true);
      view.setInt16(8, -7, true);
      view.setBigUint64(16, 2n ** 60n, true);
      view.setUint8(24, 1);
      new Uint8Array(view.buffer).set(componentBBytes, 28);
    });

    expect(codec.decode("TestGlobals.TestComponentB", componentBBytes)).toEqual(componentB);
    expect(codec.decode("TestGlobals.TestComponentB.stSub", componentBBytes.subarray(4, 12))).toEqual(
      componentA(true, 2.5),
    );
    expect(codec.decode("TestGlobals.TestComponentC", componentCBytes)).toEqual({
      ...componentA(false, 0.5),
      TestA: -7,
      TestB: 2n ** 60n,
      TestC: true,
      TestD: componentB,
    });
  });

  it("decodes a pack_mode 1 struct with no padding", () => {
    const packedBytes = bytes(23, (view) => {
      view.setUint8(0, 1);
      view.setUint32(1, 0x01020304, true);
      view.setFloat64(5, 12.25, true);
      view.setUint16(13, 0xcafe, true);
      view.setUint8(15, 1);
      view.setFloat32(19, -1.5, true);
    });

    expect(codec.decode("TestGlobals.TestPacked", packedBytes)).toEqual({
      Flag: true,
      Count: 0x01020304,
      Length: 12.25,
      Code: 0xcafe,
      Nested: componentA(true, -1.5),
    });
  });

  it("decodes strings up to the first zero byte, a PLC's Windows-1252 bytes included", () => {
    const measured = [0x47, 0x72, 0xfc, 0xdf, 0x65, 0x20, 0xb1, 0xb0, 0xe9, 0x80, 0];
    const label = text(41, "Smoke test");

    expect(codec.decode("TestGlobals.TestStrings.Length10", Uint8Array.from(measured))).toBe("Grüße ±°é€");
    expect(codec.decode("MAIN.Label", label)).toBe("Smoke test");
    expect(codec.decode("TestGlobals.TestAliases.Name", text(33, "Axis"))).toBe("Axis");
  });

  it("decodes arrays 0-based, nested per dimension, right-most index fastest", () => {
    const grid = bytes(24, (view) => {
      for (let index = 0; index < 12; index++) {
        view.setInt16(index * 2, index, true);
      }
    });
    const negative = bytes(44, (view) => {
      for (let index = 0; index < 11; index++) {
        view.setInt32(index * 4, index - 5, true);
      }
    });

    expect(codec.decode("TestGlobals.TestArrays.Grid", grid)).toEqual([
      [[0, 1], [2, 3], [4, 5]],
      [[6, 7], [8, 9], [10, 11]],
    ]);
    expect(codec.decode("TestGlobals.TestArrays.Negative", negative)).toEqual([-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5]);
    expect(codec.decode("TestGlobals.TestArrays.Negative[-5]", negative.subarray(0, 4))).toBe(-5);
  });

  it("decodes arrays of arrays, of strings and of BOOLs at their strides", () => {
    const nestedOffset = bytes(12, (view) => {
      for (let index = 0; index < 6; index++) {
        view.setUint16(index * 2, 100 + index, true);
      }
    });
    const strings = bytes(84, (view) => {
      for (let index = 0; index < 4; index++) {
        ascii(view, index * 21, `text ${String(index)}`);
      }
    });

    expect(codec.decode("TestGlobals.TestArrays.NestedOffset", nestedOffset)).toEqual([
      [100, 101],
      [102, 103],
      [104, 105],
    ]);
    expect(codec.decode("TestGlobals.TestArrays.Strings", strings)).toEqual(["text 0", "text 1", "text 2", "text 3"]);
    expect(codec.decode("TestGlobals.TestArrays.BoolGrid", Uint8Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1))).toEqual([
      [true, false, false],
      [false, true, false],
      [false, false, true],
    ]);
  });

  it("decodes an array of structs with a non-zero lower bound", () => {
    const structs = bytes(24, (view) => {
      view.setUint8(8, 1);
      view.setFloat32(12, 4.5, true);
    });

    expect(codec.decode("TestGlobals.TestComponentE.StructArray1D_StartNDX3", structs)).toEqual([
      componentA(false, 0),
      componentA(true, 4.5),
      componentA(false, 0),
    ]);
    expect(codec.decode("TestGlobals.TestComponentE.StructArray1D_StartNDX3[4]", structs.subarray(8, 16))).toEqual(
      componentA(true, 4.5),
    );
  });

  it("decodes every union member from the same bytes", () => {
    const registers = Uint8Array.of(0x78, 0x56, 0x34, 0x12, 0, 0, 0x80, 0x3f);

    expect(codec.decode("TestGlobals.TestUnion", registers.subarray(0, 4))).toEqual(registerOf(0x12345678));
    expect(codec.decode("MAIN.Registers", registers)).toEqual([registerOf(0x12345678), registerOf(0x3f800000)]);
    expect(registerOf(0x3f800000).Value).toBe(1);
  });

  it("decodes enums as their base type and passes an undeclared value through", () => {
    expect(codec.decode("TestGlobals.TestColor", Uint8Array.of(10, 0))).toBe(10);
    expect(codec.decode("TestGlobals.TestColor", Uint8Array.of(7, 0))).toBe(7);
    expect(codec.decode("TestGlobals.TestDirection", Uint8Array.of(0xff))).toBe(-1);
    expect(codec.decode("MAIN.Mode", Uint8Array.of(0xff))).toBe(255);
    expect(codec.decode("TestGlobals.TestSampleInstance", Uint8Array.of(23, 0, 0, 0))).toBe(23);
    expect(codec.decode("TestGlobals.TestLargeCode", int64(2n ** 53n + 1n))).toBe(2n ** 53n + 1n);
  });

  it("decodes an FB with its library members as opaque bytes", () => {
    const linearAxis = bytes(1192, (view) => {
      for (let index = 8; index < 1144; index++) {
        view.setUint8(index, index % 251);
      }

      view.setUint8(1144, 1);
      view.setFloat64(1152, 250, true);
      view.setFloat64(1168, -12.5, true);
      view.setUint8(1176, 2);
      view.setBigUint64(1184, 99n, true);
    });
    const axis = { PlcToNc: linearAxis.slice(16, 144), NcToPlc: linearAxis.slice(144, 400) };

    expect(codec.decode("MAIN.LinearAxis", linearAxis)).toEqual({
      Axis: axis,
      Enable: true,
      Velocity: 250,
      Busy: false,
      Position: -12.5,
      Mode: 2,
      Cycles: 99n,
    });
    expect(codec.decode("MAIN.X", linearAxis.subarray(0, 1144))).toEqual({ Axis: axis });
    expect(codec.decode("MAIN.X.Axis", linearAxis.subarray(8, 1144))).toEqual(axis);
    expect(codec.decode("MAIN.X.Axis.PlcToNc", axis.PlcToNc)).toEqual(axis.PlcToNc);
  });

  it("decodes pointers as addresses and an unset REFERENCE TO member as undefined", () => {
    const componentF = Uint8Array.from([...int64(0n), ...int64(0xdeadbeefn)]);
    const address = 0x7ff6_1234_5678n;

    expect(codec.decode("TestGlobals.TestComponentF", componentF)).toEqual({
      PointerToStruct: 0n,
      ReferenceToStruct: undefined,
    });
    expect(codec.decode("MAIN.CyclePointer", int64(address))).toBe(address);
    expect(codec.decode("MAIN.RecipePointer", int64(address))).toBe(address);
  });

  it("decodes a REFERENCE TO on its own path as its target", () => {
    expect(codec.decode("MAIN.CycleReference", Uint8Array.of(42, 0, 0, 0))).toBe(42);
    expect(codec.decode("MAIN.ComponentReference", componentBBytes)).toEqual(componentB);
  });

  it("rejects bytes of the wrong size, naming the path", () => {
    expect(() => codec.decode("MAIN.i", Uint8Array.of(1, 2))).toThrow("MAIN.i: expected 4 bytes, got 2.");
  });
});

describe("ValueCodec.referencePaths", () => {
  it("lists the REFERENCE TO members a value holds", () => {
    expect(codec.referencePaths("TestGlobals.TestComponentF")).toEqual(["TestGlobals.TestComponentF.ReferenceToStruct"]);
    expect(codec.referencePaths("TestGlobals.TestComponentC")).toEqual([]);
    expect(codec.referencePaths("MAIN.ComponentReference")).toEqual([]);
  });
});

describe("ValueCodec.encode", () => {
  it("encodes exactly the type's size, at the .tmc's offsets", () => {
    const written = codec.encode("TestGlobals.TestStandardDatatypes", standard);

    expect(written.path).toBe("TestGlobals.TestStandardDatatypes");
    expect(written.bytes).toEqual(standardBytes);
    expect(codec.encode("TestGlobals.TestLongDatatypes", long).bytes).toEqual(longBytes);
    expect(codec.encode("TestGlobals.TestBits", bits).bytes).toEqual(bitBytes);
  });

  it("stores 16#12345678 as a PLC does", () => {
    const written = codec.encode("TestGlobals.TestStandardDatatypes.TestDINT", 0x12345678);

    expect([...written.bytes]).toEqual([0x78, 0x56, 0x34, 0x12]);
  });

  it("stores the Windows-1252 bytes a PLC stores, zero-filled to n + 1", () => {
    const written = codec.encode("TestGlobals.TestStrings.Length10", "Grüße ±°é€");

    expect([...written.bytes]).toEqual([0x47, 0x72, 0xfc, 0xdf, 0x65, 0x20, 0xb1, 0xb0, 0xe9, 0x80, 0]);
    expect([...codec.encode("MAIN.Label", "ab").bytes]).toEqual([0x61, 0x62, ...new Array<number>(39).fill(0)]);
  });

  it("writes Bit8 on its own path as one byte, leaving its neighbours to the PLC", () => {
    const written = codec.encode("TestGlobals.TestBits.Bit8", true);

    expect(written).toEqual({ path: "TestGlobals.TestBits.Bit8", bytes: Uint8Array.of(1) });
    expect(codec.encode("TestGlobals.TestBits.Bit8", false).bytes).toEqual(Uint8Array.of(0));
  });

  it("packs Bit8 beside its neighbours in a whole-struct write", () => {
    const value = { ...bits, Bit0: false, Bit7: false, Bit8: true, Bit9: true };

    expect([...codec.encode("MAIN.Bits", value).bytes.subarray(0, 2)]).toEqual([0, 0b11]);
  });

  it("encodes a 64-bit enum as its base type, above 2^53", () => {
    const written = codec.encode("TestGlobals.TestLargeCode", 2n ** 63n - 1n);

    expect([...written.bytes]).toEqual([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f]);
  });

  it("widens a union member write to the zero-filled union", () => {
    expect(codec.encode("TestGlobals.TestUnion.Low", 0x1234)).toEqual({
      path: "TestGlobals.TestUnion",
      bytes: Uint8Array.of(0x34, 0x12, 0, 0),
    });
    expect(codec.encode("MAIN.Registers[1].Bytes[2]", 0xab)).toEqual({
      path: "MAIN.Registers[1]",
      bytes: Uint8Array.of(0, 0, 0xab, 0),
    });
  });

  it("writes a whole union from the one member it carries, covering the full size", () => {
    expect(codec.encode("TestGlobals.TestUnion", { Low: 0x1234 }).bytes).toEqual(Uint8Array.of(0x34, 0x12, 0, 0));
    expect(codec.encode("TestGlobals.TestUnion", { Value: 1 }).bytes).toEqual(Uint8Array.of(0, 0, 0x80, 0x3f));
  });

  it("encodes a union inside an array from its largest member", () => {
    const value = [registerOf(1), { ...registerOf(0x3f800000), Low: 0xffff }];

    expect(codec.encode("MAIN.Registers", value).bytes).toEqual(Uint8Array.of(1, 0, 0, 0, 0, 0, 0x80, 0x3f));
  });

  it("encodes a REFERENCE TO on its own path as its target", () => {
    expect(codec.encode("MAIN.CycleReference", 42)).toEqual({ path: "MAIN.CycleReference", bytes: Uint8Array.of(42, 0, 0, 0) });
    expect(codec.encode("MAIN.ComponentReference", componentB).bytes).toEqual(componentBBytes);
  });

  it.each([
    ["TestGlobals.TestStandardDatatypes.TestSINT", 128, "TestGlobals.TestStandardDatatypes.TestSINT: 128 is outside -128..127."],
    ["TestGlobals.TestComponentA", { TestBOOL: true }, "TestGlobals.TestComponentA.TestREAL: is missing."],
    [
      "TestGlobals.TestComponentA",
      { TestBOOL: true, TestREAL: 1, Extra: 0 },
      "TestGlobals.TestComponentA.Extra: is not a member of ST_ComponentA.",
    ],
    ["TestGlobals.TestComponentA", [true, 1], "TestGlobals.TestComponentA: expected an object, got an array of 2."],
    ["TestGlobals.TestStrings.Length1", "ab", "TestGlobals.TestStrings.Length1: the text takes 2 bytes"],
    ["MAIN.Label", "→", 'MAIN.Label: "→" has no Windows-1252 byte.'],
    ["TestGlobals.TestArrays.Negative", [1, 2], "TestGlobals.TestArrays.Negative: expected an array of 11 elements"],
    ["MAIN.X.Axis.PlcToNc", new Uint8Array(4), "MAIN.X.Axis.PlcToNc: expected a Uint8Array of 128 bytes, got a Uint8Array of 4."],
    ["TestGlobals.TestUnion", {}, "TestGlobals.TestUnion: a union write needs one member."],
    ["TestGlobals.TestDirection", 128, "TestGlobals.TestDirection: 128 is outside -128..127."],
  ])("rejects a write to %s that does not fit, naming the path", (path, value, message) => {
    expect(() => codec.encode(path, value)).toThrow(CodecError);
    expect(() => codec.encode(path, value)).toThrow(message);
  });

  it("names the element path of a value that does not fit inside an array", () => {
    const structs = [-2, -1, 0, 1, 2].map((index) => componentA(index === 1, 1e39));

    expect(() => codec.encode("TestGlobals.TestArrays.Structs", structs)).toThrow(
      "TestGlobals.TestArrays.Structs[-2].TestREAL: 1e+39 is outside the REAL range.",
    );
  });

  it("rejects a whole-struct write whose type holds a REFERENCE TO member", () => {
    const value = { PointerToStruct: 0n, ReferenceToStruct: componentB };

    expect(() => codec.encode("TestGlobals.TestComponentF", value)).toThrow(
      /^TestGlobals\.TestComponentF: holds the REFERENCE TO member ReferenceToStruct/,
    );
    expect(codec.encode("TestGlobals.TestComponentF.PointerToStruct", 0x1000n).bytes).toEqual(int64(0x1000n));
  });
});

describe("ValueCodec.encode of function blocks", () => {
  const hash = "0000000000000000";
  const station: LayoutMember[] = [
    { name: "Id", type: "UDINT", bitSize: 32, bitOffset: 0 },
    { name: "Drive", type: "FB_Axis", bitSize: 9152, bitOffset: 64 },
  ];
  const axes = { elementType: "FB_Axis", elementBitSize: 9152, dimensions: [{ lower: 1, length: 2 }] };
  const fbCodec = new ValueCodec(
    new LayoutTable({
      types: {
        ...examplePlcLayout.types,
        ST_Station: { kind: LayoutKind.struct, bitSize: 9216, members: station, hash },
        "ARRAY [1..2] OF FB_Axis": { kind: LayoutKind.array, bitSize: 18304, ...axes, hash },
        FB_Empty: { kind: LayoutKind.struct, bitSize: 64, members: [], hash },
      },
      symbols: {
        ...examplePlcLayout.symbols,
        "MAIN.Station": "ST_Station",
        "MAIN.Axes": "ARRAY [1..2] OF FB_Axis",
        "MAIN.Empty": "FB_Empty",
      },
    }),
  );

  it.each([
    ["MAIN.X", { Axis: {} }, "MAIN.X"],
    ["MAIN.X.Axis", { PlcToNc: new Uint8Array(128), NcToPlc: new Uint8Array(256) }, "MAIN.X.Axis"],
    ["MAIN.LinearAxis", {}, "MAIN.LinearAxis"],
    ["MAIN.LinearAxis.Axis", {}, "MAIN.LinearAxis.Axis"],
    ["MAIN.Station", { Id: 1, Drive: {} }, "MAIN.Station.Drive"],
    ["MAIN.Axes", [{}, {}], "MAIN.Axes[1]"],
    ["MAIN.Empty", {}, "MAIN.Empty"],
  ])("rejects a write to %s that covers a function block whole", (path, value, functionBlock) => {
    const message = `${functionBlock}: is a function block, whose hidden header a whole write would zero; write its members by path.`;

    expect(() => fbCodec.encode(path, value)).toThrow(CodecError);
    expect(() => fbCodec.encode(path, value)).toThrow(message);
  });

  it("encodes a write to a member below a function block", () => {
    expect(fbCodec.encode("MAIN.Station.Id", 9)).toEqual({ path: "MAIN.Station.Id", bytes: Uint8Array.of(9, 0, 0, 0) });
    expect(fbCodec.encode("MAIN.Axes[2].Axis.PlcToNc", new Uint8Array(128)).path).toBe("MAIN.Axes[2].Axis.PlcToNc");
    expect(fbCodec.encode("MAIN.LinearAxis.Enable", true).bytes).toEqual(Uint8Array.of(1));
  });
});

describe("ValueCodec round trip", () => {
  const arrays: PlcObject = {
    Bools: Array.from({ length: 10 }, (_, index) => index % 3 === 0),
    Strings: ["", "a", "Grüße", "x".repeat(20)],
    Nested: [0, 1, 2].map((row) => [0, 1, 2, 3].map((column) => row * 10 - column)),
    NestedOffset: [[1, 2], [3, 4], [5, 65535]],
    Negative: Array.from({ length: 11 }, (_, index) => (index - 5) * 1000),
    Grid: [
      [[1, 2], [3, 4], [5, 6]],
      [[-1, -2], [-3, -4], [-5, -32768]],
    ],
    BoolGrid: [[true, false, true], [false, true, false], [true, true, true]],
    Structs: [-2, -1, 0, 1, 2].map((index) => componentA(index < 0, index * 0.25)),
  };
  const structArray = (count: number): PlcObject[] =>
    Array.from({ length: count }, (_, index) => componentA(index % 2 === 0, index + 0.5));

  it.each<[string, PlcValue]>([
    ["TestGlobals.TestStandardDatatypes", standard],
    ["TestGlobals.TestLongDatatypes", long],
    ["TestGlobals.TestComponentC.TestB", 2n ** 64n - 1n],
    ["MAIN.LinearAxis.Cycles", 7n],
    ["MAIN.Counter", -(2n ** 62n)],
    ["MAIN.Uptime", 2n ** 63n],
    ["TestGlobals.TestStandardDatatypes.TestREAL", Math.fround(0.1)],
    ["TestGlobals.TestStandardDatatypes.TestLREAL", 0.1],
    [
      "TestGlobals.TestStrings",
      {
        Length1: "a",
        Length10: "Grüße ±°é€",
        Length81: "x".repeat(81),
        Length255: "y".repeat(255),
        Length1000: "z".repeat(1000),
        DefaultLength: "",
      },
    ],
    ["TestGlobals.TestStandardDatatypes.TestSTRING", "Default length"],
    ["MAIN.Label", "Smoke test"],
    ["MAIN.Enabled", true],
    ["TestGlobals.TestStandardDatatypes.TestBIT", true],
    ["TestGlobals.TestBits", bits],
    ["TestGlobals.TestBits.Bit8", true],
    ["MAIN.Bits", { ...bits, Bit8: true }],
    ["TestGlobals.TestComponentD.TestArrayDINT", [1, -2, 3, -4, 5, -6, 2147483647]],
    ["TestGlobals.TestComponentD", { TestINT: 3, TestLREAL: -0.5, TestArrayDINT: [0, 0, 0, 0, 0, 0, -1] }],
    [
      "TestGlobals.TestComponentE",
      {
        StructArray1D: structArray(3),
        StructArray1D_StartNDX3: structArray(3),
        StructArray2D: [0, 1, 2].map(() => structArray(4)),
      },
    ],
    ["TestGlobals.TestComponentE.StructArray1D_StartNDX3[5]", componentA(true, 3)],
    ["TestGlobals.TestArrays", arrays],
    ["TestGlobals.TestArrays.Grid[2,1,4]", -32768],
    ["TestGlobals.TestArrays.Nested[1]", [4, 3, 2, 1]],
    ["TestGlobals.TestArrays.NestedOffset[-1][2]", 9],
    ["TestGlobals.TestArrays.Negative[-5]", -5],
    ["TestGlobals.TestArrays.Structs[-2]", componentA(true, -2)],
    ["MAIN.Matrix", [[1, 2, 3], [4, 5, 6], [7, 8, 9.5]]],
    ["MAIN.Matrix[1,3]", 3.25],
    ["MAIN.Registers", [registerOf(0x12345678), registerOf(0xffffffff)]],
    ["TestGlobals.TestUnion", registerOf(0x3f800000)],
    ["TestGlobals.TestColor", 10],
    ["TestGlobals.TestColor", 7],
    ["TestGlobals.TestDirection", -1],
    ["MAIN.Direction", 1],
    ["TestGlobals.TestMode", 255],
    ["MAIN.Mode", 2],
    ["MAIN.LinearAxis.Mode", 1],
    ["TestGlobals.TestSampleInstance", 23],
    ["TestGlobals.TestLargeCode", 2n ** 53n + 1n],
    ["TestGlobals.TestLargeCode", 2n ** 63n - 1n],
    ["TestGlobals.TestPacked", { Flag: true, Count: 7, Length: 1.25, Code: 9, Nested: componentA(true, 8) }],
    ["TestGlobals.TestComponentA", componentA(true, 2.5)],
    ["TestGlobals.TestComponentB", componentB],
    ["TestGlobals.TestComponentB.stSub", componentA(false, -4)],
    ["TestGlobals.TestComponentC", { ...componentA(true, 1), TestA: 2, TestB: 3n, TestC: false, TestD: componentB }],
    ["MAIN.X.Axis.PlcToNc", new Uint8Array(128).fill(7)],
    ["MAIN.LinearAxis.Axis.NcToPlc", new Uint8Array(256).fill(1)],
    ["MAIN.LinearAxis.Enable", true],
    ["MAIN.LinearAxis.Velocity", 100],
    ["MAIN.Speed", 250],
    ["TestGlobals.TestAliases.Speed", 1.5],
    [
      "TestGlobals.TestAliases",
      { Speed: 1.5, Name: "Axis", Position: [1, 2, 3], Speeds: [10, 20, 30] },
    ],
    ["TestGlobals.TestAliases.Name", "x".repeat(32)],
    ["TestGlobals.TestAliases.Position", [0.5, -0.5, 0]],
    ["TestGlobals.TestAliases.Speeds", [1, 2, 3]],
    ["TestGlobals.TestSubranges", { Percent: 100, Gear: 6, Offset: -10, Level: -100000, Ticks: 4_000_000_000 }],
    ["TestGlobals.TestSubranges.Percent", 0],
    ["TestGlobals.TestShadowedNames", { value: -1, Count: 65535 }],
    ["TestGlobals.TestShadowedNames.value", 5],
    ["TestGlobals.lastUpdate", -2147483648],
    ["TestGlobals.TestComponentF.PointerToStruct", 0n],
    ["MAIN.CyclePointer", 0x7ff6_1234_5678n],
    ["MAIN.RecipePointer", 2n ** 64n - 1n],
    ["MAIN.CycleReference", 4_000_000_000],
    ["MAIN.ComponentReference", componentB],
    ["MAIN.ComponentReference.stSub.TestREAL", 0.75],
  ])("decodes the encoded %s back to its value", (path, value) => {
    expect(roundTrip(path, value)).toEqual(value);
  });
});

describe("ValueCodec member encodings", () => {
  const textLayout: ProgramLayout = {
    types: {
      "STRING(20)": { kind: LayoutKind.string, bitSize: 168, length: 20, encoding: StringEncoding.windows1252, hash: "" },
      T_Name: { kind: LayoutKind.alias, bitSize: 168, baseType: "STRING(20)", hash: "" },
      "ARRAY [0..1] OF STRING(20)": {
        kind: LayoutKind.array,
        bitSize: 336,
        elementType: "STRING(20)",
        elementBitSize: 168,
        dimensions: [{ lower: 0, length: 2 }],
        hash: "",
      },
      ST_Text: {
        kind: LayoutKind.struct,
        bitSize: 840,
        members: [
          { name: "plain", bitOffset: 0, bitSize: 168, type: "STRING(20)" },
          { name: "utf8", bitOffset: 168, bitSize: 168, type: "STRING(20)", encoding: StringEncoding.utf8 },
          { name: "alias", bitOffset: 336, bitSize: 168, type: "T_Name", encoding: StringEncoding.utf8 },
          { name: "names", bitOffset: 504, bitSize: 336, type: "ARRAY [0..1] OF STRING(20)", encoding: StringEncoding.utf8 },
        ],
        hash: "",
      },
    },
    symbols: { "MAIN.text": "ST_Text" },
  };
  const textCodec = new ValueCodec(new LayoutTable(textLayout));
  const sample = "Grüße ±°é€";
  const utf8Bytes = [0x47, 0x72, 0xc3, 0xbc, 0xc3, 0x9f, 0x65, 0x20, 0xc2, 0xb1, 0xc2, 0xb0, 0xc3, 0xa9, 0xe2, 0x82, 0xac];
  const windows1252Bytes = [0x47, 0x72, 0xfc, 0xdf, 0x65, 0x20, 0xb1, 0xb0, 0xe9, 0x80];

  /** `stored` zero-filled to one `STRING(20)`. */
  function string20(stored: readonly number[]): number[] {
    return [...stored, ...Array<number>(21 - stored.length).fill(0)];
  }

  it("stores a UTF-8 member as UTF-8 bytes and decodes them back", () => {
    const written = textCodec.encode("MAIN.text.utf8", sample);

    expect([...written.bytes]).toEqual(string20(utf8Bytes));
    expect(textCodec.decode("MAIN.text.utf8", written.bytes)).toBe(sample);
  });

  it("keeps a member without an encoding in Windows-1252 beside UTF-8 ones, through aliases and arrays", () => {
    const value = { plain: sample, utf8: sample, alias: sample, names: [sample, "é"] };
    const written = textCodec.encode("MAIN.text", value);

    expect([...written.bytes.subarray(0, 42)]).toEqual([...string20(windows1252Bytes), ...string20(utf8Bytes)]);
    expect([...written.bytes.subarray(42, 63)]).toEqual(string20(utf8Bytes));
    expect([...written.bytes.subarray(84, 105)]).toEqual(string20([0xc3, 0xa9]));
    expect(textCodec.decode("MAIN.text", written.bytes)).toEqual(value);
  });

  it("decodes an element of a UTF-8 array member on its own path as UTF-8", () => {
    const written = textCodec.encode("MAIN.text.names[1]", "€");

    expect([...written.bytes]).toEqual(string20([0xe2, 0x82, 0xac]));
    expect(textCodec.decode("MAIN.text.names[1]", written.bytes)).toBe("€");
  });
});
