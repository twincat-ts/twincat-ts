import { describe, expect, it } from "vitest";

import { decode, encode } from "./codec.ts";
import type { ClientMessage, GatewayMessage } from "./messages.ts";

describe("codec", () => {
  it("round-trips a bigint above 2^53", () => {
    const value = 2n ** 53n + 1n;
    const message: ClientMessage = { op: "write", id: 1, path: "MAIN.nCount", value };

    expect(decode(encode(message))).toEqual(message);
  });

  it("round-trips the largest ULINT and the smallest LINT", () => {
    const updates = [
      { path: "MAIN.nMax", seq: 1, value: 2n ** 64n - 1n },
      { path: "MAIN.nMin", seq: 2, value: -(2n ** 63n) },
    ];
    const message: GatewayMessage = { op: "values", updates };

    expect(decode(encode(message))).toEqual(message);
  });

  it("keeps the sign of -0, alone and inside an array", () => {
    const message: ClientMessage = { op: "write", id: 3, path: "MAIN.a", value: [-0, 0] };

    expect(decode(encode(message))).toStrictEqual(message);
  });

  it("keeps a small bigint a bigint and a large number a number", () => {
    const message: ClientMessage = { op: "write", id: 2, path: "MAIN.a", value: [5n, 2 ** 40] };

    const decoded = decode(encode(message));

    expect(decoded).toEqual(message);
    expect(decoded).toHaveProperty("value", [5n, 2 ** 40]);
    expect(decoded).not.toHaveProperty("value", [5, 2n ** 40n]);
  });

  it("round-trips every message kind", () => {
    const messages: (ClientMessage | GatewayMessage)[] = [
      { op: "subscribe", paths: ["MAIN.x", "GVL.m[1,2].x"] },
      { op: "unsubscribe", paths: ["MAIN.x"] },
      { op: "read", id: 7, path: "MAIN.arr[-1]" },
      { op: "ping", t: 1730380000000 },
      { op: "hello", target: "127.0.0.1.1.1:851", symbolVersion: 3, typesHash: "" },
      { op: "result", id: 7, value: { fSpeed: 1.5, bOn: true } },
      { op: "result", id: 8, error: "Access denied." },
      { op: "status", plc: "run", mismatched: ["MAIN.st"] },
      { op: "pong", t: 1730380000000 },
    ];

    for (const message of messages) {
      expect(decode(encode(message))).toEqual(message);
    }
  });

  it("leaves out keys whose value is undefined", () => {
    const message: GatewayMessage = { op: "result", id: 1, error: undefined };

    const decoded = decode(encode(message));

    expect(decoded).toStrictEqual({ op: "result", id: 1 });
    expect(decoded).not.toHaveProperty("error");
  });

  it("rejects trailing bytes", () => {
    const frame = new Uint8Array([...encode({ op: "ping", t: 1 }), 0]);

    expect(() => decode(frame)).toThrow(RangeError);
  });
});
