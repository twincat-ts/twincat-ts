import { describe, expect, it } from "vitest";

import { DateLiteral, DateTimeLiteral, DurationLiteral, TimeOfDayLiteral } from "./time-literal.ts";

/** The largest 64-bit nanosecond count. */
const allOnes = 2n ** 64n - 1n;

describe("DurationLiteral", () => {
  const literal = new DurationLiteral();

  it("names every non-zero unit", () => {
    const nanoseconds = 93_784_005_006_007n;

    expect(literal.format(nanoseconds)).toBe("LTIME#1d2h3m4s5ms6us7ns");
  });

  it("reads zero as 0ns", () => {
    expect(literal.format(0n)).toBe("LTIME#0ns");
  });

  it("reads the largest count to the nanosecond", () => {
    expect(literal.format(allOnes)).toBe("LTIME#213503d23h34m33s709ms551us615ns");
  });
});

describe("TimeOfDayLiteral", () => {
  const literal = new TimeOfDayLiteral();

  it("pads the clock and keeps every significant fraction digit", () => {
    expect(literal.format(86_399_999_999_999n)).toBe("LTOD#23:59:59.999999999");
    expect(literal.format(3_723_500_000_000n)).toBe("LTOD#01:02:03.5");
  });

  it("drops the fraction on a whole second", () => {
    expect(literal.format(0n)).toBe("LTOD#00:00:00");
  });
});

describe("DateLiteral", () => {
  it("reads the day of the count", () => {
    const literal = new DateLiteral();

    expect(literal.format(0n)).toBe("LDATE#1970-01-01");
    expect(literal.format(213_503n * 86_400_000_000_000n)).toBe("LDATE#2554-07-21");
  });
});

describe("DateTimeLiteral", () => {
  it("reads the date, the clock and the fraction", () => {
    const literal = new DateTimeLiteral();

    expect(literal.format(0n)).toBe("LDT#1970-01-01-00:00:00");
    expect(literal.format(allOnes)).toBe("LDT#2554-07-21-23:34:33.709551615");
  });
});
