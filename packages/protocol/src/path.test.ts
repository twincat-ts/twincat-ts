import { describe, expect, it } from "vitest";

import { formatPath, parsePath, type PathSegment } from "./path.ts";

const cases: [string, PathSegment[]][] = [
  ["MAIN", ["MAIN"]],
  ["MAIN.x", ["MAIN", "x"]],
  ["MAIN.arr[5]", ["MAIN", "arr", [5]]],
  ["GVL.m[1,2].x", ["GVL", "m", [1, 2], "x"]],
  ["MAIN.arr[-3]", ["MAIN", "arr", [-3]]],
  ["MAIN.m[-1,0,7]", ["MAIN", "m", [-1, 0, 7]]],
  ["MAIN.nested[2][-4].fSpeed", ["MAIN", "nested", [2], [-4], "fSpeed"]],
  ["GVL_Motors.aAxis[10].stStatus.bReady", ["GVL_Motors", "aAxis", [10], "stStatus", "bReady"]],
  ["_Private.x_1", ["_Private", "x_1"]],
  ["", []],
];

describe("formatPath", () => {
  it.each(cases)("formats %s", (path, segments) => {
    expect(formatPath(segments)).toBe(path);
  });

  it("rejects a member name the syntax cannot hold", () => {
    expect(() => formatPath(["MAIN", "a.b"])).toThrow();
    expect(() => formatPath(["MAIN", ""])).toThrow();
    expect(() => formatPath(["MAIN", "1x"])).toThrow();
  });

  it("rejects an empty or non-integer index group", () => {
    expect(() => formatPath(["MAIN", "arr", []])).toThrow();
    expect(() => formatPath(["MAIN", "arr", [1.5]])).toThrow();
    expect(() => formatPath(["MAIN", "arr", [Number.NaN]])).toThrow();
  });
});

describe("parsePath", () => {
  it("reads several indices when the first is 0", () => {
    expect(parsePath("GVL.m[0,0].x")).toEqual(["GVL", "m", [0, 0], "x"]);
    expect(parsePath("GVL.m[0,-1,3]")).toEqual(["GVL", "m", [0, -1, 3]]);
  });

  it.each(cases)("parses %s", (path, segments) => {
    expect(parsePath(path)).toEqual(segments);
  });

  it.each(cases)("round-trips the segments of %s", (_path, segments) => {
    expect(parsePath(formatPath(segments))).toEqual(segments);
  });

  it.each([
    ".MAIN",
    "MAIN.",
    "MAIN..x",
    "MAIN.arr[]",
    "MAIN.arr[1,]",
    "MAIN.arr[ 1]",
    "MAIN.arr[01]",
    "MAIN.arr[-0]",
    "MAIN.arr[1",
    "MAIN.arr]",
    "MAIN.arr[1]x",
    "MAIN.1x",
    "MAIN.arr[99999999999999999999]",
  ])("rejects %s", (path) => {
    expect(() => parsePath(path)).toThrow(SyntaxError);
  });
});
