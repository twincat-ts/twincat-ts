import { describe, expect, it } from "vitest";

import { accept, reject } from "../shared/value-parser.ts";
import { Int64Parser } from "./int64-parser.ts";
import { Int64Types } from "./int64-type.ts";
import { Time32Parser } from "./time32-parser.ts";
import { Time32Types } from "./time32-type.ts";

describe("Time32Parser", () => {
  const time = new Time32Parser(Time32Types.TIME);

  it("reads a literal with its short or long prefix, or none, in any case", () => {
    expect(time.parse("T#1s")).toEqual(accept(1000));
    expect(time.parse("time#1M30S")).toEqual(accept(90_000));
    expect(time.parse("1h500ms")).toEqual(accept(3_600_500));
  });

  it("reads a bare number as the stored count", () => {
    expect(time.parse("1500")).toEqual(accept(1500));
    expect(time.parse("16#FF")).toEqual(accept(255));
  });

  it("rejects another type's prefix, units out of order and a time finer than the count", () => {
    const error = reject("Enter T#0d0h0m0s0ms, or a count of ms.");

    expect(time.parse("TOD#12:00:00")).toEqual(error);
    expect(time.parse("T#1s1m")).toEqual(error);
    expect(time.parse("T#1us")).toEqual(error);
    expect(time.parse("T#")).toEqual(error);
  });

  it("states the range as literals when a literal lies outside it", () => {
    expect(time.parse("T#50d")).toEqual(reject("Out of range. Allowed: T#0ms..T#49d17h2m47s295ms"));
  });

  it("reads clocks, dates and both together", () => {
    expect(new Time32Parser(Time32Types.TOD).parse("TOD#12:00:00.5")).toEqual(accept(43_200_500));
    expect(new Time32Parser(Time32Types.DATE).parse("D#2000-01-01")).toEqual(accept(946_684_800));
    expect(new Time32Parser(Time32Types.DT).parse("DT#2000-01-01-00:00:01")).toEqual(accept(946_684_801));
  });

  it("rejects a clock or date that does not exist", () => {
    expect(new Time32Parser(Time32Types.TOD).parse("24:00:00").ok).toBe(false);
    expect(new Time32Parser(Time32Types.DATE).parse("2001-02-29").ok).toBe(false);
    expect(new Time32Parser(Time32Types.DATE).parse("1969-12-31").ok).toBe(false);
  });
});

describe("Int64Parser on time types", () => {
  it("reads back every literal its type prints, to the nanosecond", () => {
    for (const type of [Int64Types.LTIME, Int64Types.LDATE, Int64Types.LDT, Int64Types.LTOD]) {
      for (const count of [type.range.min, type.range.max]) {
        const text = type.literal?.format(count) ?? "";

        expect(new Int64Parser(type).parse(text)).toEqual(accept(count));
      }
    }
  });
});
