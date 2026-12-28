import { type GeneratedTypes, TypeTable } from "../shared/type-table.ts";

/** An enum on the default `INT` base. */
export const E_Color = { Red: 0, Green: 1, Blue: 10 } as const;

/** A signed enum on a `SINT` base. */
export const E_Direction = { Reverse: -1, Stop: 0, Forward: 1 } as const;

/** An enum on a `BYTE` base, up to the top of its range. */
export const E_Mode = { Off: 0, Manual: 1, Auto: 2, Service: 255 } as const;

/** An enum on a 64-bit `LINT` base, with values beyond double precision. */
export const E_LargeCode = {
  Negative: -1n,
  Zero: 0n,
  AboveDoublePrecision: 9007199254740993n,
  LintMax: 9223372036854775807n,
} as const;

/** A test PLC's declared types, in the shape codegen emits them. */
export const fakeTypes = new TypeTable({
  typeInfo: {
    E_Color: { base: "INT" },
    E_Direction: { base: "SINT" },
    E_LargeCode: { base: "LINT" },
    E_Mode: { base: "BYTE" },
    T_AmsPort: { base: "UINT" },
    T_Name: { base: "STRING(32)" },
    T_Percent: { base: "INT", min: 0, max: 100 },
    T_Speed: { base: "LREAL" },
    T_Utf8Name: { base: "STRING(20)" },
    "USINT (1..6)": { base: "USINT", min: 1, max: 6 },
    "UDINT (0..4000000000)": { base: "UDINT", min: 0, max: 4000000000 },
  },
  E_Color,
  E_Direction,
  E_LargeCode,
  E_Mode,
} as GeneratedTypes);
