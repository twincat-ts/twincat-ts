import { describe, expect, it } from "vitest";

import { Preset } from "./preset.ts";
import type { ValueFormatter } from "./value-formatter.ts";

const decimal: ValueFormatter<number> = { text: (value) => String(value) };

describe("Preset", () => {
  it("names the label and the value it writes", () => {
    const preset = new Preset("min", -128);

    expect(preset.writeName("MAIN.ints.s8", decimal)).toBe("Write min (-128) to MAIN.ints.s8");
  });

  it("names the value once when the label is the value", () => {
    const preset = new Preset("-1", -1);

    expect(preset.writeName("MAIN.ints.s8", decimal)).toBe("Write -1 to MAIN.ints.s8");
  });

  it("details its value beside the label, unless the label says it", () => {
    expect(new Preset("Minimum", -128).detail(decimal)).toBe("-128");
    expect(new Preset("Byte order", 0x1234, "16#1234").detail(decimal)).toBe("16#1234");
    expect(new Preset("-1", -1).detail(decimal)).toBeUndefined();
  });

  it("shortens a long value to its first characters and its length", () => {
    const preset = new Preset("Exactly 1000", "A".repeat(1000));
    const plain: ValueFormatter<string> = { text: (value) => value };

    expect(preset.writeName("Length1000", plain)).toBe(`Write Exactly 1000 (${"A".repeat(24)}… (len 1000)) to Length1000`);
  });
});
