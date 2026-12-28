import { readFileSync } from "node:fs";
import { join } from "node:path";

import { type GatewayConfig, type GatewayConfigInput, resolveConfig } from "../../src/config.ts";

/** True when the live tests run against the soft-PLC on the dev PC. */
export const isLive = process.env.TWINCAT_TS_LIVE === "1";

/** Last byte of the local AMS NetID each live client joins the bench broker under, one per concurrent client. */
export const BenchClient = {
  gateway: 23,
  plcControl: 24,
  typeHashes: 25,
  /** The one `bench.config.json` names for `main.ts`. */
  main: 26,
} as const;

export type BenchClient = (typeof BenchClient)[keyof typeof BenchClient];

/** Path of the config `main.ts` reads to reach the example PLC in the bench container. */
export const benchConfigPath = join(import.meta.dirname, "bench.config.json");

const benchInput = JSON.parse(readFileSync(benchConfigPath, "utf8")) as GatewayConfigInput;

/** The bench config as `client`: its last NetID byte and its ADS port shift by the client's distance from `main`. */
export function benchConfig(client: BenchClient): GatewayConfig {
  const mqtt = benchInput.mqtt;
  if (mqtt === undefined) {
    throw new Error(`${benchConfigPath} names no mqtt broker.`);
  }

  const netIdBytes = mqtt.localAmsNetId.split(".").slice(0, -1);
  const localAmsNetId = [...netIdBytes, String(client)].join(".");
  const localAdsPort = mqtt.localAdsPort + client - BenchClient.main;
  return resolveConfig({ ...benchInput, mqtt: { ...mqtt, localAmsNetId, localAdsPort } });
}
