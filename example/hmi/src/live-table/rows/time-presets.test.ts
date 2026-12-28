import { Int64Types, Time32Types } from "@twincat-ts/react-ui";
import { describe, expect, it } from "vitest";

import { timePresets } from "./time-presets.ts";

describe("timePresets", () => {
  it("gives every type a round value that reads as its label says", () => {
    const { LTIME, LTOD, LDATE, LDT } = Int64Types;
    const types = [...Object.values(Time32Types), LTIME, LTOD, LDATE, LDT];
    const read = types.map((type) => type.literal?.format(timePresets({ range: type.range, literal: type.literal })[2]?.value ?? -1n));

    expect(read).toEqual([
      "T#1s",
      "TOD#12:00:00",
      "D#2000-01-01",
      "DT#2000-01-01-00:00:01",
      "LTIME#1s",
      "LTOD#12:00:00",
      "LDATE#2000-01-01",
      "LDT#2000-01-01-00:00:00.000000001",
    ]);
  });

  it("stops DATE's maximum at the last midnight", () => {
    expect(timePresets(Time32Types.DATE)[1]?.value).toBe(4_294_944_000n);
  });
});
