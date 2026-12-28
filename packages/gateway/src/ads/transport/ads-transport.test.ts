import type { AdsClientSettings, AdsTransportHandlers as ClientHandlers } from "@twincat-ts/ads-client";
import { describe, expectTypeOf, it } from "vitest";

import type { AdsTransport, AdsTransportHandlers } from "./ads-transport.ts";
import { MqttTransport } from "./mqtt-transport.ts";
import { TcpTransport } from "./tcp-transport.ts";

type ClientTransport = NonNullable<AdsClientSettings["transport"]>;

describe("AdsTransport", () => {
  it("mirrors the transport setting of the patched ads-client", () => {
    expectTypeOf<AdsTransport>().toExtend<ClientTransport>();
    expectTypeOf<ClientTransport>().toExtend<AdsTransport>();
    expectTypeOf<AdsTransportHandlers>().toEqualTypeOf<ClientHandlers>();
  });

  it("is implemented by the TCP and MQTT transports", () => {
    expectTypeOf<TcpTransport>().toExtend<AdsTransport>();
    expectTypeOf<MqttTransport>().toExtend<AdsTransport>();
  });
});
