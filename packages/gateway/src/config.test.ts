import { describe, expect, it } from "vitest";

import {
  defaultAdsPort,
  defaultCycleTimeMs,
  defaultTopicPrefix,
  type GatewayConfigInput,
  resolveConfig,
} from "./config.ts";

const target = { name: "PLC", amsNetId: "192.168.1.10.1.1" };

const mqtt = { brokerUrl: "mqtt://127.0.0.1:1884", localAmsNetId: "192.168.1.100.1.20", localAdsPort: 32020 };

describe("resolveConfig", () => {
  it("fills the ADS port, cycle time and transport defaults", () => {
    const config = resolveConfig({ target });

    expect(config).toEqual({
      target: { name: "PLC", amsNetId: "192.168.1.10.1.1", adsPort: defaultAdsPort },
      cycleTimeMs: defaultCycleTimeMs,
      transport: "tcp",
    });
  });

  it("reaches the first PLC on this computer when nothing is configured", () => {
    expect(resolveConfig()).toEqual({
      target: { name: "PLC", amsNetId: "127.0.0.1.1.1", adsPort: defaultAdsPort },
      cycleTimeMs: defaultCycleTimeMs,
      transport: "tcp",
    });
  });

  it("keeps explicit values", () => {
    const config = resolveConfig({
      target: { name: "Line2", amsNetId: "localhost", adsPort: 852 },
      cycleTimeMs: 50,
    });

    expect(config).toEqual({
      target: { name: "Line2", amsNetId: "localhost", adsPort: 852 },
      cycleTimeMs: 50,
      transport: "tcp",
    });
  });

  it.each(["", "PLC.Main", "1PLC", "PLC[1]"])("rejects the target name %j", (name) => {
    expect(() => resolveConfig({ target: { ...target, name } })).toThrow("Target name");
  });

  it.each(["192.168.1.10.1", "192.168.1.10.1.1.1", "192.168.1.256.1.1", "192.168.01.10.1.1", "a.b.c.d.e.f"])(
    "rejects the AMS NetID %s",
    (amsNetId) => {
      expect(() => resolveConfig({ target: { ...target, amsNetId } })).toThrow("AMS NetID");
    },
  );

  it.each([0, 65536, 851.5])("rejects ADS port %d", (adsPort) => {
    expect(() => resolveConfig({ target: { ...target, adsPort } })).toThrow(RangeError);
  });

  it.each([0, -10, Number.NaN, Number.POSITIVE_INFINITY])("rejects cycle time %d", (cycleTimeMs) => {
    expect(() => resolveConfig({ target, cycleTimeMs })).toThrow(RangeError);
  });
});

describe("resolveConfig with a listen address", () => {
  it("keeps the host and port", () => {
    const config = resolveConfig({ target, listen: { host: "0.0.0.0", port: 9000 } });

    expect(config.listen).toEqual({ host: "0.0.0.0", port: 9000 });
  });

  it("keeps the allowed origins, and rejects one that no browser sends", () => {
    const allowedOrigins = ["http://192.168.1.50:8080"];

    expect(resolveConfig({ listen: { allowedOrigins } }).listen).toEqual({ allowedOrigins });
    expect(() => resolveConfig({ listen: { allowedOrigins: ["192.168.1.50"] } })).toThrow("Allowed origin");
  });

  it.each([-1, 65536, 80.5])("rejects the port %d", (port) => {
    expect(() => resolveConfig({ target, listen: { port } })).toThrow(RangeError);
  });

  it("rejects an empty host, which would listen on every interface", () => {
    expect(() => resolveConfig({ target, listen: { host: "" } })).toThrow("listen host");
  });
});

describe("resolveConfig with the mqtt transport", () => {
  /** Resolves a one-target mqtt config, with `overrides` applied to the input. */
  function resolveMqtt(overrides: Partial<GatewayConfigInput> = {}) {
    return resolveConfig({ target, transport: "mqtt", mqtt, ...overrides });
  }

  it("fills the topic prefix default and keeps the broker settings", () => {
    const tls = { ca: "CA PEM", rejectUnauthorized: false };

    const config = resolveMqtt({ mqtt: { ...mqtt, username: "gateway", password: "secret", tls } });

    expect(config).toEqual({
      target: { name: "PLC", amsNetId: "192.168.1.10.1.1", adsPort: defaultAdsPort },
      cycleTimeMs: defaultCycleTimeMs,
      transport: "mqtt",
      mqtt: { ...mqtt, topicPrefix: defaultTopicPrefix, username: "gateway", password: "secret", tls },
    });
  });

  it("keeps an explicit topic prefix", () => {
    const config = resolveMqtt({ mqtt: { ...mqtt, topicPrefix: "Plant/Ads" } });

    expect(config).toMatchObject({ mqtt: { topicPrefix: "Plant/Ads" } });
  });

  it("rejects mqtt without an mqtt block", () => {
    expect(() => resolveConfig({ target, transport: "mqtt" })).toThrow("needs an mqtt block");
  });

  it("rejects a config that names no PLC", () => {
    expect(() => resolveMqtt({ target: undefined })).toThrow("target.amsNetId");
  });

  it("rejects a localhost target", () => {
    expect(() => resolveMqtt({ target: { amsNetId: "localhost" } })).toThrow("target.amsNetId");
  });

  it("rejects an unknown transport", () => {
    const input = { target, transport: "serial" } as unknown as GatewayConfigInput;

    expect(() => resolveConfig(input)).toThrow("neither tcp nor mqtt");
  });

  it.each(["", "127.0.0.1:1884", "http://127.0.0.1:1884"])("rejects the broker URL %j", (brokerUrl) => {
    expect(() => resolveMqtt({ mqtt: { ...mqtt, brokerUrl } })).toThrow("Broker URL");
  });

  it.each(["", "Ads/#", "Ads/+/x"])("rejects the topic prefix %j", (topicPrefix) => {
    expect(() => resolveMqtt({ mqtt: { ...mqtt, topicPrefix } })).toThrow("topic prefix");
  });

  it.each(["localhost", "192.168.1.100.1", "192.168.1.256.1.20"])("rejects the local AMS NetID %s", (localAmsNetId) => {
    expect(() => resolveMqtt({ mqtt: { ...mqtt, localAmsNetId } })).toThrow("Local AMS NetID");
  });

  it.each([0, 65536, 1.5])("rejects local ADS port %d", (localAdsPort) => {
    expect(() => resolveMqtt({ mqtt: { ...mqtt, localAdsPort } })).toThrow(RangeError);
  });
});
