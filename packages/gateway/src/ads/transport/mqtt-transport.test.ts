import { describe, expect, it } from "vitest";

import type { MqttConfig } from "../../config.ts";
import type { AdsTransportHandlers } from "./ads-transport.ts";
import { withAmsTcpHeader } from "./ams-tcp-header.ts";
import { FakeMqttClient } from "./fake-mqtt-client.ts";
import { MqttTransport, type MqttSession } from "./mqtt-transport.ts";

const config: MqttConfig = {
  brokerUrl: "mqtt://127.0.0.1:1884",
  topicPrefix: "AdsOverMqtt",
  localAmsNetId: "192.168.1.100.1.20",
  localAdsPort: 32020,
};

const plcNetId = "15.15.15.15.1.1";
const offline = '<info><online name="twincat-ts" osVersion="0.0.0" osPlatform="0">false</online></info>';
const online = '<info><online name="twincat-ts" osVersion="0.0.0" osPlatform="0">true</online></info>';

/** Records every handler call the transport makes. */
class RecordingHandlers implements AdsTransportHandlers {
  readonly received: Buffer[] = [];
  readonly closes: boolean[] = [];
  readonly errors: Error[] = [];

  data(data: Buffer): void {
    this.received.push(data);
  }

  close(hadError: boolean): void {
    this.closes.push(hadError);
  }

  error(err: Error): void {
    this.errors.push(err);
  }
}

/** A 32-byte AMS header addressed to `target` from `source`, carrying ADS `command`, plus `data`. */
function amsPacket(target: string, source: string, command: number, data = Buffer.alloc(0)): Buffer {
  const header = Buffer.alloc(32);
  Buffer.from(target.split(".").map(Number)).copy(header, 0);
  header.writeUInt16LE(851, 6);
  Buffer.from(source.split(".").map(Number)).copy(header, 8);
  header.writeUInt16LE(32020, 14);
  header.writeUInt16LE(command, 16);
  header.writeUInt32LE(data.length, 20);
  return Buffer.concat([header, data]);
}

/** A transport connected through a fresh fake. */
async function connected(): Promise<{ transport: MqttTransport; fake: FakeMqttClient; handlers: RecordingHandlers }> {
  const fake = new FakeMqttClient();
  const transport = new MqttTransport(config, fake.connect);
  const handlers = new RecordingHandlers();
  await transport.connect(handlers);
  return { transport, fake, handlers };
}

describe("MqttTransport", () => {
  it("names its topics after the prefix and NetIDs", () => {
    const transport = new MqttTransport(config);

    expect(transport.infoTopic).toBe("AdsOverMqtt/192.168.1.100.1.20/info");
    expect(transport.responseTopic).toBe("AdsOverMqtt/192.168.1.100.1.20/ams/res");
    expect(transport.requestTopic(plcNetId)).toBe("AdsOverMqtt/15.15.15.15.1.1/ams");
  });

  it("joins the broker with a retained offline last will and no MQTT reconnect", async () => {
    const tls = { ca: "CA PEM", rejectUnauthorized: false };
    const fake = new FakeMqttClient();
    const transport = new MqttTransport({ ...config, username: "gateway", password: "secret", tls }, fake.connect);

    await transport.connect(new RecordingHandlers());

    expect(fake.connects).toHaveLength(1);
    expect(fake.connects[0]?.brokerUrl).toBe(config.brokerUrl);
    expect(fake.connects[0]?.options).toMatchObject({
      will: { topic: transport.infoTopic, payload: Buffer.from(offline), retain: true, qos: 1 },
      reconnectPeriod: 0,
      username: "gateway",
      password: "secret",
      ca: "CA PEM",
      rejectUnauthorized: false,
    });
  });

  it("subscribes to its response topic and announces itself online, retained", async () => {
    const { transport, fake } = await connected();

    expect(fake.subscriptions).toEqual([transport.responseTopic]);
    expect(fake.published).toEqual([{ topic: transport.infoTopic, payload: Buffer.from(online), retain: true }]);
  });

  it("strips the AMS/TCP header and publishes to the target NetID's request topic", async () => {
    const { transport, fake } = await connected();
    const toPlc = amsPacket(plcNetId, config.localAmsNetId, 2, Buffer.from([1, 2]));
    const toOther = amsPacket("10.0.0.1.1.1", config.localAmsNetId, 2);

    transport.write(Buffer.concat([withAmsTcpHeader(toPlc), withAmsTcpHeader(toOther)]));

    expect(fake.published.slice(1)).toEqual([
      { topic: "AdsOverMqtt/15.15.15.15.1.1/ams", payload: toPlc, retain: false },
      { topic: "AdsOverMqtt/10.0.0.1.1.1/ams", payload: toOther, retain: false },
    ]);
  });

  it("prepends the AMS/TCP header to responses and device notifications", async () => {
    const { transport, fake, handlers } = await connected();
    const response = amsPacket(config.localAmsNetId, plcNetId, 2, Buffer.from([0, 0, 0, 0]));
    const notification = amsPacket(config.localAmsNetId, plcNetId, 8, Buffer.from([9]));

    fake.deliver(transport.responseTopic, response);
    fake.deliver(transport.responseTopic, notification);

    expect(handlers.received).toEqual([withAmsTcpHeader(response), withAmsTcpHeader(notification)]);
  });

  it("ignores messages on other topics", async () => {
    const { fake, handlers } = await connected();

    fake.deliver("AdsOverMqtt/15.15.15.15.1.1/info", Buffer.from(online));

    expect(handlers.received).toEqual([]);
  });

  it("forwards broker errors", async () => {
    const { fake, handlers } = await connected();
    const error = new Error("broker hiccup");

    fake.fail(error);

    expect(handlers.errors).toEqual([error]);
  });

  it("reports a lost broker once and refuses writes afterwards", async () => {
    const { transport, fake, handlers } = await connected();

    fake.drop();
    fake.drop();

    expect(handlers.closes).toEqual([false]);
    const request = withAmsTcpHeader(amsPacket(plcNetId, config.localAmsNetId, 2));
    expect(() => {
      transport.write(request);
    }).toThrow("not connected");
  });

  it("announces itself offline on close, leaves the broker and reports nothing", async () => {
    const { transport, fake, handlers } = await connected();

    await transport.close();

    expect(fake.published.at(-1)).toEqual({ topic: transport.infoTopic, payload: Buffer.from(offline), retain: true });
    expect(fake.ends).toBe(1);
    expect(handlers.closes).toEqual([]);
  });

  it("leaves the broker on close even when the offline announcement fails", async () => {
    const { transport, fake } = await connected();
    const failure = new Error("publish timed out");
    fake.publishAsync = () => Promise.reject(failure);

    await expect(transport.close()).rejects.toBe(failure);

    expect(fake.ends).toBe(1);
  });

  it("refuses a second connect but connects again after close", async () => {
    const { transport, fake } = await connected();

    await expect(transport.connect(new RecordingHandlers())).rejects.toThrow("already connected");

    await transport.close();
    await transport.connect(new RecordingHandlers());

    expect(fake.connects).toHaveLength(2);
  });

  it("leaves the broker when closed while connecting", async () => {
    const fake = new FakeMqttClient();
    let release: (session: MqttSession) => void = () => undefined;
    const pending = new Promise<MqttSession>((resolve) => {
      release = resolve;
    });
    const transport = new MqttTransport(config, () => pending);

    const connecting = transport.connect(new RecordingHandlers());
    await transport.close();
    release(fake);

    await expect(connecting).rejects.toThrow("closed while connecting");
    expect(fake.ends).toBe(1);
  });

  it("rejects when the broker cannot be reached", async () => {
    const fake = new FakeMqttClient();
    fake.connectError = new Error("connect ECONNREFUSED");
    const transport = new MqttTransport(config, fake.connect);

    await expect(transport.connect(new RecordingHandlers())).rejects.toThrow("ECONNREFUSED");
  });
});
