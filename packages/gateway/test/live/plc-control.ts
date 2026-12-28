import { ADS, type Client } from "@twincat-ts/ads-client";

import { createAdsClient } from "../../src/ads/ads-client-factory.ts";
import { BenchClient, benchConfig } from "./bench.ts";

/** Stops and starts the example PLC over its own ADS connection, as an operator in XAE would. */
export class PlcControl {
  readonly #client: Client;

  constructor() {
    const config = benchConfig(BenchClient.plcControl);
    this.#client = createAdsClient(config);
  }

  /** Puts the PLC in Stop. */
  async stop(): Promise<void> {
    await this.#connect();
    await this.#client.stopPlc();
  }

  /** Puts the PLC in Run. */
  async start(): Promise<void> {
    await this.#connect();
    await this.#client.startPlc();
  }

  /** Puts the PLC in Run unless it already is, as read from the PLC itself. */
  async ensureRunning(): Promise<void> {
    await this.#connect();
    const { adsState } = await this.#client.readPlcRuntimeState();
    if (adsState !== ADS.ADS_STATE.Run) {
      await this.#client.startPlc();
    }
  }

  /** Closes the ADS connection, if one is open. */
  async close(): Promise<void> {
    if (!this.#client.connection.connected) {
      return;
    }

    await this.#client.disconnect();
  }

  async #connect(): Promise<void> {
    if (this.#client.connection.connected) {
      return;
    }

    await this.#client.connect();
  }
}
