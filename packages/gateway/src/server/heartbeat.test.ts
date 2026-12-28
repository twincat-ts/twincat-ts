import { describe, expect, it } from "vitest";

import { answerPing } from "./heartbeat.ts";

describe("answerPing", () => {
  it("echoes the client's clock time in a pong", () => {
    expect(answerPing({ op: "ping", t: 1_761_900_000_123.5 })).toEqual({ op: "pong", t: 1_761_900_000_123.5 });
  });
});
