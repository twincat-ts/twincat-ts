import { LayoutKind, type UnionLayout } from "@twincat-ts/protocol";
import { describe, expect, it } from "vitest";

import { CodecError } from "./base-coders.ts";
import { UnionCoder } from "./union-coder.ts";

const path = "TestGlobals.TestUnion";

/** `U_Register`: a 4-byte region seen as a DWORD, a REAL, bytes, words, and a low WORD. */
const register: UnionLayout = {
  kind: LayoutKind.union,
  bitSize: 32,
  members: [
    { name: "Raw", bitOffset: 0, bitSize: 32, type: "DWORD" },
    { name: "Value", bitOffset: 0, bitSize: 32, type: "REAL" },
    { name: "Bytes", bitOffset: 0, bitSize: 32, type: "ARRAY [0..3] OF BYTE" },
    { name: "Words", bitOffset: 0, bitSize: 32, type: "ARRAY [0..1] OF WORD" },
    { name: "Low", bitOffset: 0, bitSize: 16, type: "WORD" },
  ],
};

describe("UnionCoder", () => {
  const coder = new UnionCoder(register);

  it("writes the one member a value carries", () => {
    expect(coder.writeMember({ Low: 5 }, path).name).toBe("Low");
    expect(coder.writeMember({ Words: [1, 2] }, path).name).toBe("Words");
  });

  it("writes the largest member a value carries", () => {
    expect(coder.writeMember({ Low: 5, Bytes: [1, 2, 3, 4] }, path).name).toBe("Bytes");
  });

  it("writes the first declared of equally large members", () => {
    const decoded = { Raw: 1, Value: 1.4e-45, Bytes: [1, 0, 0, 0], Words: [1, 0], Low: 1 };

    expect(coder.writeMember(decoded, path).name).toBe("Raw");
    expect(coder.writeMember({ Words: [1, 0], Value: 1.4e-45 }, path).name).toBe("Value");
  });

  it("rejects an unknown member, naming its path", () => {
    expect(() => coder.writeMember({ Low: 1, High: 2 }, path)).toThrow(/^TestGlobals\.TestUnion\.High: /);
  });

  it("rejects a value with no member", () => {
    expect(() => coder.writeMember({}, path)).toThrow(CodecError);
  });
});
