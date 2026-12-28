import { describe, expect, it } from "vitest";

import { time32TypeOf, Time32Types } from "./time32-type.ts";

describe("time32TypeOf", () => {
  it("finds each type by its short and its full name", () => {
    expect(time32TypeOf("TIME")).toBe(Time32Types.TIME);
    expect(time32TypeOf("TOD")).toBe(Time32Types.TOD);
    expect(time32TypeOf("TIME_OF_DAY")).toBe(Time32Types.TOD);
    expect(time32TypeOf("DATE")).toBe(Time32Types.DATE);
    expect(time32TypeOf("DT")).toBe(Time32Types.DT);
    expect(time32TypeOf("DATE_AND_TIME")).toBe(Time32Types.DT);
  });

  it("knows no other type", () => {
    expect(time32TypeOf("LTIME")).toBeUndefined();
    expect(time32TypeOf("UDINT")).toBeUndefined();
    expect(time32TypeOf("constructor")).toBeUndefined();
  });
});

describe("Time32Types", () => {
  it("bounds each type by the latest value its literal can state", () => {
    expect(Time32Types.TIME.range.max).toBe(4294967295n);
    expect(Time32Types.TOD.range.max).toBe(86399999n);
    expect(Time32Types.DATE.range.max).toBe(4294944000n);
    expect(Time32Types.DT.range.max).toBe(4294967295n);
  });

  it("reads milliseconds for TIME and TOD", () => {
    expect(Time32Types.TIME.literal.format(4294967295n)).toBe("T#49d17h2m47s295ms");
    expect(Time32Types.TIME.literal.format(1000n)).toBe("T#1s");
    expect(Time32Types.TIME.literal.format(0n)).toBe("T#0ms");
    expect(Time32Types.TOD.literal.format(86399999n)).toBe("TOD#23:59:59.999");
    expect(Time32Types.TOD.literal.format(43200000n)).toBe("TOD#12:00:00");
  });

  it("reads seconds since 1970 for DATE and DT", () => {
    expect(Time32Types.DATE.literal.format(4294944000n)).toBe("D#2106-02-07");
    expect(Time32Types.DATE.literal.format(946684800n)).toBe("D#2000-01-01");
    expect(Time32Types.DT.literal.format(4294967295n)).toBe("DT#2106-02-07-06:28:15");
    expect(Time32Types.DT.literal.format(946684801n)).toBe("DT#2000-01-01-00:00:01");
    expect(Time32Types.DT.literal.format(0n)).toBe("DT#1970-01-01-00:00:00");
  });
});
