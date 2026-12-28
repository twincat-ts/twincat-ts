import { describe, expect, it } from "vitest";

import { StructDraft } from "./struct-draft.ts";

const live = { bActive: true, stSub: { TestBOOL: false, TestREAL: 1.5 }, fActualSpeed: -0 };

describe("StructDraft", () => {
  it("changes its members at any depth and keeps the rest of the live value", () => {
    const draft = new StructDraft([
      { memberPath: ["bActive"], value: false },
      { memberPath: ["stSub", "TestREAL"], value: 2.25 },
    ]);

    expect(draft.over(live)).toEqual({ bActive: false, stSub: { TestBOOL: false, TestREAL: 2.25 }, fActualSpeed: -0 });
  });

  it("leaves the live value itself alone", () => {
    new StructDraft([{ memberPath: ["stSub", "TestBOOL"], value: true }]).over(live);

    expect(live.stSub.TestBOOL).toBe(false);
  });

  it("changes a member whose name is an object's own API", () => {
    const draft = new StructDraft([{ memberPath: ["constructor"], value: 3 }]);

    expect(draft.over({ constructor: 1, Count: 2 })).toEqual({ constructor: 3, Count: 2 });
  });
});
