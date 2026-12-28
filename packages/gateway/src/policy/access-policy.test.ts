import { describe, expect, it } from "vitest";

import { AllowAllPolicy } from "./access-policy.ts";

describe("AllowAllPolicy", () => {
  it("allows every read", () => {
    expect(new AllowAllPolicy().allowRead()).toBe(true);
  });

  it("allows every write", () => {
    expect(new AllowAllPolicy().allowWrite()).toBe(true);
  });
});
