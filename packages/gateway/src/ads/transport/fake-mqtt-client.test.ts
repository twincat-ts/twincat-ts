import { describe, expect, expectTypeOf, it } from "vitest";

import { FakeMqttClient } from "./fake-mqtt-client.ts";
import type { MqttSession } from "./mqtt-transport.ts";

describe("FakeMqttClient", () => {
  it("is an MqttSession", () => {
    expectTypeOf<FakeMqttClient>().toExtend<MqttSession>();
  });

  it("records connects and resolves to itself", async () => {
    const fake = new FakeMqttClient();

    const session = await fake.connect("mqtt://broker", { reconnectPeriod: 0 });

    expect(session).toBe(fake);
    expect(fake.connected).toBe(true);
    expect(fake.connects).toEqual([{ brokerUrl: "mqtt://broker", options: { reconnectPeriod: 0 } }]);
  });

  it("rejects connects with the configured error", async () => {
    const fake = new FakeMqttClient();
    fake.connectError = new Error("refused");

    await expect(fake.connect("mqtt://broker", {})).rejects.toThrow("refused");
  });

  it("records publishes with their retain flag", async () => {
    const fake = new FakeMqttClient();

    await fake.publishAsync("a", "text", { retain: true, qos: 1 });
    fake.publish("b", Buffer.from([1]));

    expect(fake.published).toEqual([
      { topic: "a", payload: Buffer.from("text"), retain: true },
      { topic: "b", payload: Buffer.from([1]), retain: false },
    ]);
  });

  it("delivers messages, errors and closes to its listeners", async () => {
    const fake = new FakeMqttClient();
    await fake.connect("mqtt://broker", {});
    const events: string[] = [];
    fake.on("message", (topic, payload) => events.push(`${topic}:${payload.toString()}`));
    fake.on("error", (error) => events.push(error.message));
    fake.on("close", () => events.push("close"));

    fake.deliver("t", Buffer.from("hi"));
    fake.fail(new Error("oops"));
    await fake.endAsync();

    expect(events).toEqual(["t:hi", "oops", "close"]);
    expect(fake.connected).toBe(false);
    expect(fake.ends).toBe(1);
  });
});
