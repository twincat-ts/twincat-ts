import { describe, expect, it } from "vitest";

import { resolveConfig } from "../config.ts";
import { createAdsClient } from "./ads-client-factory.ts";
import { MqttTransport } from "./transport/mqtt-transport.ts";
import { TcpTransport } from "./transport/tcp-transport.ts";

const target = { name: "PLC", amsNetId: "15.15.15.15.1.1", adsPort: 851 };

const mqtt = { brokerUrl: "mqtt://127.0.0.1:1884", localAmsNetId: "192.168.1.100.1.20", localAdsPort: 32020 };

describe("createAdsClient", () => {
  it("builds a client over TCP to the local router by default", () => {
    const config = resolveConfig({ target });

    const client = createAdsClient(config);

    expect(client.settings.transport).toBeInstanceOf(TcpTransport);
    expect(client.settings).toMatchObject({ targetAmsNetId: "15.15.15.15.1.1", targetAdsPort: 851 });
    expect(client.settings.localAmsNetId).toBeFalsy();
    expect(client.settings.localAdsPort).toBeFalsy();
  });

  it("builds a client over MQTT with a fixed local AMS address, so no router port is registered", () => {
    const config = resolveConfig({ target, transport: "mqtt", mqtt });

    const client = createAdsClient(config);

    expect(client.settings.transport).toBeInstanceOf(MqttTransport);
    expect((client.settings.transport as MqttTransport).config).toEqual({ ...mqtt, topicPrefix: "AdsOverMqtt" });
    expect(client.settings).toMatchObject({
      targetAmsNetId: "15.15.15.15.1.1",
      targetAdsPort: 851,
      localAmsNetId: "192.168.1.100.1.20",
      localAdsPort: 32020,
    });
  });

  it.each(["tcp", "mqtt"] as const)("leaves reconnects to the gateway and caches nothing over %s", (transport) => {
    const config = resolveConfig({ target, transport, mqtt });

    const client = createAdsClient(config);

    expect(client.settings).toMatchObject({ autoReconnect: false, disableCaching: true });
  });
});
