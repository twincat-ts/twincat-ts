import { describe, expect, it } from "vitest";

import { parseConfigFile } from "./config-file.ts";

/** Parses `config` as the text of a config file. */
function parse(config: unknown) {
  return parseConfigFile(JSON.stringify(config));
}

describe("parseConfigFile", () => {
  it("returns a config that uses every section", () => {
    const config = {
      target: { name: "PLC", amsNetId: "192.168.1.10.1.1", adsPort: 851 },
      layoutPath: "layout.ts",
      listen: { host: "0.0.0.0", port: 8851, allowedOrigins: ["http://192.168.1.50"] },
      transport: "mqtt",
      mqtt: { brokerUrl: "mqtts://broker", localAmsNetId: "1.2.3.4.1.1", localAdsPort: 32020, tls: { ca: "CA PEM" } },
    };

    expect(parse(config)).toEqual(config);
  });

  it("accepts a config that leaves everything to its default", () => {
    expect(parse({})).toEqual({});
  });

  it.each([
    [{ targets: [] }, 'The config has an unknown field "targets"'],
    [{ target: { amsNetID: "1.2.3.4.1.1" } }, 'target has an unknown field "amsNetID"'],
    [{ listen: { allowedOrigin: [] } }, 'listen has an unknown field "allowedOrigin"'],
    [{ mqtt: { broker: "" } }, 'mqtt has an unknown field "broker"'],
    [{ mqtt: { tls: { cafile: "" } } }, 'mqtt.tls has an unknown field "cafile"'],
  ])("rejects the misspelled field in %j", (config, message) => {
    expect(() => parse(config)).toThrow(message);
  });

  it.each([[null], [[]], ["text"]])("rejects a file that holds %j", (config) => {
    expect(() => parse(config)).toThrow("is not an object");
  });

  it("rejects a section that is a list", () => {
    expect(() => parse({ target: [] })).toThrow("target is not an object");
  });
});
