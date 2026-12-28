import { Preset } from "@twincat-ts/react-ui";

import type { TimeType } from "./time-row.ts";

/** A round value of each 32-bit time type that catches a ms, s or ns mix-up and a wrong epoch, by the type's name. */
const unitPresets: Readonly<Partial<Record<string, readonly [string, bigint]>>> = {
  TIME: ["One second", 1000n],
  TOD: ["Noon", 43_200_000n],
  DATE: ["Year 2000", 946_684_800n],
  DT: ["Year 2000 + 1 s", 946_684_801n],
  LTIME: ["One second", 1_000_000_000n],
  LTOD: ["Noon", 43_200_000_000_000n],
  LDATE: ["Year 2000", 946_684_800_000_000_000n],
  LDT: ["Year 2000 + 1 ns", 946_684_800_000_000_001n],
};

/** The menu of a time row: zero, the maximum, and the round value of its type. */
export function timePresets(type: TimeType): Preset<bigint>[] {
  const presets = [new Preset("Zero", 0n), new Preset("Maximum", type.range.max)];
  const unit = unitPresets[type.range.name];
  return unit === undefined ? presets : [...presets, new Preset(...unit)];
}
