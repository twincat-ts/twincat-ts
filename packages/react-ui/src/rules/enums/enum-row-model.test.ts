import { describe, expect, it } from "vitest";

import { FakeLiveNode } from "../testing/fake-live-node.ts";
import { E_Color, E_Mode, fakeTypes } from "../testing/fake-types.ts";
import { EnumRowModel } from "./enum-row-model.ts";
import type { EnumValue } from "./enum-type.ts";

describe("EnumRowModel", () => {
  const color = new EnumRowModel(new FakeLiveNode<EnumValue>("TestGlobals.TestColor", "E_Color"), E_Color, fakeTypes);
  const mode = new EnumRowModel(new FakeLiveNode<EnumValue>("TestGlobals.TestMode", "E_Mode"), E_Mode, fakeTypes);

  it("shows fewer than four members as a segmented control and four or more as a dropdown", () => {
    expect(color.usesDropdown).toBe(false);
    expect(mode.usesDropdown).toBe(true);
  });

  it("offers one write per member, labelled with its name", () => {
    expect(mode.members.map((member) => member.label)).toEqual(["Off", "Manual", "Auto", "Service"]);
  });

  it("names a member write with its value and path", () => {
    expect(color.writeName(1)).toBe("Write Green (1) to TestGlobals.TestColor");
  });

  it("fills the Raw input with the chosen member's value", () => {
    expect(mode.entryOf("Service")).toBe("255");
    expect(mode.entryOf("")).toBe("");
  });

  it("shows the member the Raw input writes as the dropdown's choice", () => {
    expect(mode.choiceOf("255")).toBe("Service");
    expect(mode.choiceOf("16#FF")).toBe("Service");
    expect(mode.choiceOf("99")).toBe("");
    expect(mode.choiceOf("")).toBe("");
  });
});
