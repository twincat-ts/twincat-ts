import { describe, expect, it } from "vitest";

import { accept, reject } from "./value-parser.ts";

describe("Parsed", () => {
  it("accepts a value", () => {
    expect(accept(-128)).toEqual({ ok: true, value: -128 });
  });

  it("rejects with the inline error", () => {
    expect(reject("Out of range. Allowed: -32768..32767")).toEqual({
      ok: false,
      error: "Out of range. Allowed: -32768..32767",
    });
  });
});
