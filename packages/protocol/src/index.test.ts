import { describe, expect, it } from "vitest";

import * as protocol from "./index.ts";

describe("@twincat-ts/protocol", () => {
  it("exports the runtime surface", () => {
    expect(Object.keys(protocol).sort()).toEqual([
      "LayoutKind",
      "PlcArray",
      "StringEncoding",
      "TypeHasher",
      "canonicalLine",
      "decode",
      "encode",
      "formatPath",
      "parsePath",
    ]);
  });

  it("hashes a layout through the public surface", () => {
    const hasher = new protocol.TypeHasher({ E_Mode: { kind: protocol.LayoutKind.alias, bitSize: 16, baseType: "INT" } });

    expect(hasher.hash("E_Mode")).toMatch(/^[0-9a-f]{16}$/);
  });
});
