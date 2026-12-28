import { describe, expect, it } from "vitest";

import { MalformedMessageError, parseClientMessage } from "./client-message.ts";

describe("parseClientMessage accepting", () => {
  it.each([
    { op: "subscribe", paths: ["MAIN.fSpeed", "GVL.m[1,2].x"] },
    { op: "unsubscribe", paths: [] },
    { op: "read", id: 1, path: "MAIN.fSpeed" },
    { op: "write", id: 2, path: "MAIN.fSpeed", value: { nested: [1n, 2] } },
    { op: "write", id: 3, path: "MAIN.fSpeed", value: null },
    { op: "ping", t: 1_761_900_000_000 },
    { op: "ping", t: 1_761_900_000_000.25 },
    { op: "ping", t: -0.5 },
  ])("returns the $op message it holds", (frame) => {
    expect(parseClientMessage(frame)).toEqual(frame);
  });

  it("drops fields the op does not carry", () => {
    expect(parseClientMessage({ op: "ping", t: 4, extra: true })).toEqual({ op: "ping", t: 4 });
  });
});

describe("parseClientMessage rejecting", () => {
  it.each([
    ["a list", []],
    ["null", null],
    ["a string", "subscribe"],
    ["an unknown op", { op: "rpc" }],
    ["paths that are not a list", { op: "subscribe", paths: "MAIN.fSpeed" }],
    ["paths holding a number", { op: "subscribe", paths: ["MAIN.fSpeed", 3] }],
    ["a read without an id", { op: "read", path: "MAIN.fSpeed" }],
    ["a read with a string id", { op: "read", id: "1", path: "MAIN.fSpeed" }],
    ["a read with an infinite id", { op: "read", id: Infinity, path: "MAIN.fSpeed" }],
    ["a read without a path", { op: "read", id: 1 }],
    ["a write without a value", { op: "write", id: 1, path: "MAIN.fSpeed" }],
    ["a ping without a time", { op: "ping" }],
    ["a ping with a string time", { op: "ping", t: "4" }],
  ])("throws on %s", (_name, frame) => {
    expect(() => parseClientMessage(frame)).toThrow(MalformedMessageError);
  });

  it.each([NaN, Infinity, -Infinity])("throws on a ping whose time is %s", (t) => {
    const parse = () => parseClientMessage({ op: "ping", t });

    expect(parse).toThrow(MalformedMessageError);
    expect(parse).toThrow("`t` must be a finite number.");
  });
});
