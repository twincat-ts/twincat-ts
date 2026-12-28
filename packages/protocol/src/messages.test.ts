import { describe, expect, expectTypeOf, it } from "vitest";

import type { ClientMessage, GatewayMessage, ReadableMessage, UnreadableMessage } from "./messages.ts";

/** The fields of a gateway message other than `op`, narrowed on `op`. */
function gatewayFields(message: GatewayMessage): string[] {
  switch (message.op) {
    case "hello":
      return [message.target, String(message.symbolVersion), message.typesHash];
    case "values":
      return message.updates.map(({ path, seq }) => `${path}#${String(seq)}`);
    case "result":
      return [String(message.id), message.error ?? "ok"];
    case "status":
      return [message.plc, ...message.mismatched];
    case "pong":
      return [String(message.t)];
    case "unreadable":
      return [message.path, message.reason, String(message.adsError ?? "no code")];
    case "readable":
      return [message.path];
  }
}

describe("messages", () => {
  it("narrows a gateway message on op", () => {
    const status: GatewayMessage = { op: "status", plc: "offline", mismatched: ["MAIN.st"] };
    const values: GatewayMessage = { op: "values", updates: [{ path: "MAIN.x", seq: 4, value: 1 }] };

    expect(gatewayFields(status)).toEqual(["offline", "MAIN.st"]);
    expect(gatewayFields(values)).toEqual(["MAIN.x#4"]);
  });

  it("carries an ADS code on unreadable only when the failure has one", () => {
    const failed: GatewayMessage = { op: "unreadable", path: "MAIN.ref", reason: "No target.", adsError: 1796 };
    const denied: GatewayMessage = { op: "unreadable", path: "MAIN.x", reason: "Not allowed." };

    expect(gatewayFields(failed)).toEqual(["MAIN.ref", "No target.", "1796"]);
    expect(gatewayFields(denied)).toEqual(["MAIN.x", "Not allowed.", "no code"]);
    expectTypeOf<Extract<GatewayMessage, { op: "unreadable" }>>().toEqualTypeOf<UnreadableMessage>();
  });

  it("names only the path on readable", () => {
    const readable: GatewayMessage = { op: "readable", path: "MAIN.ref" };

    expect(gatewayFields(readable)).toEqual(["MAIN.ref"]);
    expectTypeOf<Extract<GatewayMessage, { op: "readable" }>>().toEqualTypeOf<ReadableMessage>();
  });

  it("pairs the heartbeat ping with a pong of the same shape", () => {
    expectTypeOf<Extract<ClientMessage, { op: "ping" }>>().toEqualTypeOf<{ op: "ping"; t: number }>();
    expectTypeOf<Extract<GatewayMessage, { op: "pong" }>>().toEqualTypeOf<{ op: "pong"; t: number }>();
  });

  it("keeps client and gateway ops apart", () => {
    expectTypeOf<ClientMessage["op"]>().toEqualTypeOf<"subscribe" | "unsubscribe" | "read" | "write" | "ping">();
    expectTypeOf<GatewayMessage["op"]>().toEqualTypeOf<
      "hello" | "values" | "result" | "status" | "pong" | "unreadable" | "readable"
    >();
  });

  it("rejects a message with an unknown op", () => {
    // @ts-expect-error: "rpc" is not a client op
    const message: ClientMessage = { op: "rpc", id: 1 };

    expect(message.op).toBe("rpc");
  });
});
