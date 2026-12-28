import { Client } from "@twincat-ts/ads-client";

import { AdsTransportKind, type GatewayConfig } from "../config.ts";
import { MqttTransport } from "./transport/mqtt-transport.ts";
import { TcpTransport } from "./transport/tcp-transport.ts";

/**
 * An unconnected ads-client for the target and transport `config` names.
 * The gateway's connection monitor owns reconnects, and every symbol lookup goes to the PLC.
 */
export function createAdsClient(config: GatewayConfig): Client {
  // An online change keeps the symbol version, so ads-client would never invalidate its symbol cache.
  const settings = {
    targetAmsNetId: config.target.amsNetId,
    targetAdsPort: config.target.adsPort,
    autoReconnect: false,
    disableCaching: true,
    // The gateway reports a lost connection and each retry itself.
    hideConsoleWarnings: true,
  };
  if (config.transport !== AdsTransportKind.mqtt) {
    return new Client({ ...settings, transport: new TcpTransport() });
  }

  // ads-client skips router port registration only when both local fields are set.
  return new Client({
    ...settings,
    transport: new MqttTransport(config.mqtt),
    localAmsNetId: config.mqtt.localAmsNetId,
    localAdsPort: config.mqtt.localAdsPort,
  });
}
