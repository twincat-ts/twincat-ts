import { describe, expect, it } from "vitest";

import { EnumInfo } from "./enum-info.ts";

describe("EnumInfo", () => {
  it("holds a value beyond the safe integer range exactly", () => {
    const enumerator = new EnumInfo("Big", 18446744073709551615n, undefined);

    expect(enumerator.value).toBe(18446744073709551615n);
    expect(enumerator.comment).toBeUndefined();
  });
});
