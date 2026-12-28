import { formatPath } from "@twincat-ts/protocol";

import type { ListenOptions } from "./server/gateway-server.ts";
import { OriginRule } from "./server/origin-rule.ts";

/** The PLC runtime the gateway serves. */
export interface TargetConfig {
  /** Root name of the generated tree for this target, such as `PLC`; `hello` reports it. */
  readonly name: string;
  /** AMS NetID of the target, such as `192.168.1.10.1.1`; `localhost` is the runtime on this computer too. */
  readonly amsNetId: string;
  /** ADS port of the PLC runtime, such as 851 for the first TwinCAT 3 PLC. */
  readonly adsPort: number;
}

/** How the gateway carries ADS to its PLC: a TCP socket to an AMS router, or ADS-over-MQTT through a broker. */
export const AdsTransportKind = {
  tcp: "tcp",
  mqtt: "mqtt",
} as const;
export type AdsTransportKind = (typeof AdsTransportKind)[keyof typeof AdsTransportKind];

/** TLS material for an `mqtts:` or `wss:` broker, as PEM text. */
export interface MqttTlsConfig {
  /** Certificate authority that signed the broker's certificate. */
  readonly ca?: string;
  /** Client certificate the gateway presents. */
  readonly cert?: string;
  /** Private key of the client certificate. */
  readonly key?: string;
  /** False to accept a broker certificate that fails verification; true when omitted. */
  readonly rejectUnauthorized?: boolean;
}

/** Where and as whom the gateway joins an ADS-over-MQTT broker. */
export interface MqttConfig {
  /** Broker URL, such as `mqtt://127.0.0.1:1884`. */
  readonly brokerUrl: string;
  /** First topic level of every ADS-over-MQTT topic, such as `AdsOverMqtt`. */
  readonly topicPrefix: string;
  /** Broker user name. */
  readonly username?: string;
  /** Broker password. */
  readonly password?: string;
  /** TLS material for an encrypted broker connection. */
  readonly tls?: MqttTlsConfig;
  /** AMS NetID the gateway announces and receives responses on, such as `192.168.1.100.1.20`. */
  readonly localAmsNetId: string;
  /** ADS port the gateway sends from, fixed because no router assigns one. */
  readonly localAdsPort: number;
}

/** Settings shared by every transport. */
interface GatewayBaseConfig {
  /** The PLC runtime the gateway serves. */
  readonly target: TargetConfig;
  /** Cycle time at which the PLC checks each subscribed value for a change. */
  readonly cycleTimeMs: number;
  /** Path of the generated `layout.ts` the gateway's codec decodes with. */
  readonly layoutPath?: string;
  /** Websocket address; loopback on the default port when omitted. */
  readonly listen?: ListenOptions;
}

/** A gateway that reaches its PLC through an AMS router over TCP. */
interface TcpGatewayConfig extends GatewayBaseConfig {
  /** `tcp` when omitted. */
  readonly transport?: typeof AdsTransportKind.tcp;
}

/** A gateway that reaches its PLC over ADS-over-MQTT. */
interface MqttGatewayConfig extends GatewayBaseConfig {
  readonly transport: typeof AdsTransportKind.mqtt;
  /** The broker and the gateway's own AMS address on it. */
  readonly mqtt: MqttConfig;
}

/** Settings for one gateway. */
export type GatewayConfig = TcpGatewayConfig | MqttGatewayConfig;

/** A `TargetConfig` whose fields may each be left to their default. */
export type TargetConfigInput = Partial<TargetConfig>;

/** An `MqttConfig` whose topic prefix may be left to the default. */
export interface MqttConfigInput extends Omit<MqttConfig, "topicPrefix"> {
  /** First topic level of every ADS-over-MQTT topic; `defaultTopicPrefix` when omitted. */
  readonly topicPrefix?: string;
}

/** A `GatewayConfig` whose optional fields may be left to their defaults. */
export interface GatewayConfigInput {
  /** The PLC runtime the gateway serves; the first one on this computer when omitted. */
  readonly target?: TargetConfigInput;
  /** Notification cycle time; `defaultCycleTimeMs` when omitted. */
  readonly cycleTimeMs?: number;
  /** How ADS reaches the PLC; `tcp` when omitted. */
  readonly transport?: AdsTransportKind;
  /** The broker, required when `transport` is `mqtt`. */
  readonly mqtt?: MqttConfigInput;
  /** Path of the generated `layout.ts` the gateway's codec decodes with. */
  readonly layoutPath?: string;
  /** Websocket address; loopback on the default port when omitted. */
  readonly listen?: ListenOptions;
}

/** Name a target has unless configured, which is also the symbol tree's default name. */
export const defaultTargetName = "PLC";

/** AMS NetID of the TwinCAT runtime on this computer. */
export const loopbackAmsNetId = "127.0.0.1.1.1";

/** ADS port of the first TwinCAT 3 PLC runtime. */
export const defaultAdsPort = 851;

/** Notification cycle time every subscription uses unless configured. */
export const defaultCycleTimeMs = 10;

/** ADS-over-MQTT topic prefix TwinCAT uses unless configured. */
export const defaultTopicPrefix = "AdsOverMqtt";

const amsNetIdBytes = 6;

const transportKinds: readonly string[] = Object.values(AdsTransportKind);

const brokerProtocols = ["mqtt:", "mqtts:", "ws:", "wss:"];

/** The config `input` describes, with defaults filled in; throws on a field the gateway cannot use. */
export function resolveConfig(input: GatewayConfigInput = {}): GatewayConfig {
  const cycleTimeMs = input.cycleTimeMs ?? defaultCycleTimeMs;
  if (!Number.isFinite(cycleTimeMs) || cycleTimeMs <= 0) {
    throw new RangeError(`Cycle time ${String(cycleTimeMs)} ms is not a positive number.`);
  }

  const target = resolveTarget(input.target);
  const transport = input.transport ?? AdsTransportKind.tcp;
  if (!transportKinds.includes(transport)) {
    throw new Error(`Transport "${transport}" is neither tcp nor mqtt.`);
  }

  const shared = {
    target,
    cycleTimeMs,
    ...(input.layoutPath === undefined ? {} : { layoutPath: input.layoutPath }),
    ...(input.listen === undefined ? {} : { listen: resolveListen(input.listen) }),
  };
  if (transport === AdsTransportKind.tcp) {
    return { ...shared, transport };
  }

  if (input.mqtt === undefined) {
    throw new Error("The mqtt transport needs an mqtt block with the broker URL and the local AMS address.");
  }

  if (target.amsNetId === "localhost" || target.amsNetId === loopbackAmsNetId) {
    throw new Error("The mqtt transport needs the PLC's own AMS NetID as target.amsNetId, because a broker has no local PLC.");
  }

  return { ...shared, transport, mqtt: resolveMqtt(input.mqtt) };
}

function resolveTarget({
  name = defaultTargetName,
  amsNetId = loopbackAmsNetId,
  adsPort = defaultAdsPort,
}: TargetConfigInput = {}): TargetConfig {
  requireRootName(name);
  if (!isAmsNetId(amsNetId)) {
    throw new Error(`"${amsNetId}" is not an AMS NetID such as 192.168.1.10.1.1.`);
  }

  requireAdsPort(adsPort);
  return { name, amsNetId, adsPort };
}

function resolveListen(listen: ListenOptions): ListenOptions {
  const { host, port, allowedOrigins } = listen;
  if (host === "") {
    throw new Error("The listen host is empty; leave it out to listen on this machine only.");
  }

  if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535)) {
    throw new RangeError(`Listen port ${String(port)} is outside 0 to 65535.`);
  }

  // Only its check matters here: the server builds its own rule.
  new OriginRule(allowedOrigins);
  return listen;
}

function resolveMqtt(input: MqttConfigInput): MqttConfig {
  const topicPrefix = input.topicPrefix ?? defaultTopicPrefix;
  requireBrokerUrl(input.brokerUrl);
  if (topicPrefix === "" || /[+#]/.test(topicPrefix)) {
    throw new Error(`MQTT topic prefix "${topicPrefix}" is empty or holds a wildcard.`);
  }

  if (!isNumericAmsNetId(input.localAmsNetId)) {
    throw new Error(`Local AMS NetID "${input.localAmsNetId}" is not an AMS NetID such as 192.168.1.100.1.20.`);
  }

  requireAdsPort(input.localAdsPort);
  return { ...input, topicPrefix };
}

function requireBrokerUrl(text: string): void {
  const url = URL.parse(text);
  if (url === null || !brokerProtocols.includes(url.protocol)) {
    throw new Error(`Broker URL "${text}" is not an mqtt:, mqtts:, ws: or wss: URL.`);
  }
}

function requireAdsPort(adsPort: number): void {
  if (!Number.isInteger(adsPort) || adsPort < 1 || adsPort > 65535) {
    throw new RangeError(`ADS port ${String(adsPort)} is outside 1 to 65535.`);
  }
}

function requireRootName(name: string): void {
  try {
    formatPath([name]);
  } catch (error) {
    throw new Error(`Target name "${name}" is not a valid PLC identifier.`, { cause: error });
  }
}

function isAmsNetId(text: string): boolean {
  return text === "localhost" || isNumericAmsNetId(text);
}

function isNumericAmsNetId(text: string): boolean {
  const bytes = text.split(".");
  return bytes.length === amsNetIdBytes && bytes.every(isByte);
}

function isByte(text: string): boolean {
  return /^(0|[1-9][0-9]{0,2})$/.test(text) && Number(text) <= 255;
}
