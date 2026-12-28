import type { ClientMessage } from "@twincat-ts/protocol";
import { describe, expectTypeOf, it } from "vitest";

import type { SubscriptionMessage, Transport } from "./transport.ts";

describe("Transport", () => {
  it("lets the store send only subscribe and unsubscribe", () => {
    expectTypeOf<SubscriptionMessage>().toExtend<ClientMessage>();
    expectTypeOf<SubscriptionMessage["op"]>().toEqualTypeOf<"subscribe" | "unsubscribe">();
    expectTypeOf<Transport["send"]>().parameter(0).toEqualTypeOf<SubscriptionMessage>();
  });

  it("answers read and write as promises", () => {
    expectTypeOf<Transport["read"]>().returns.toEqualTypeOf<Promise<unknown>>();
    expectTypeOf<Transport["write"]>().returns.toEqualTypeOf<Promise<void>>();
  });
});
