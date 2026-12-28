import { connectAsync, type IClientOptions, type IClientPublishOptions } from "mqtt";

import type { MqttConfig } from "../../config.ts";
import type { AdsTransport, AdsTransportHandlers } from "./ads-transport.ts";
import { AmsTcpDeframer, withAmsTcpHeader } from "./ams-tcp-header.ts";

/** Events of a broker connection that the transport listens to. */
export interface MqttSessionEvents {
  /** A message arrived on a subscribed topic. */
  message: (topic: string, payload: Buffer) => void;
  /** The broker connection closed. */
  close: () => void;
  /** The broker connection failed. */
  error: (error: Error) => void;
}

/** The part of an mqtt.js client the transport uses. */
export interface MqttSession {
  /** True while the broker connection is up. */
  readonly connected: boolean;
  on(event: "message", listener: MqttSessionEvents["message"]): unknown;
  on(event: "close", listener: MqttSessionEvents["close"]): unknown;
  on(event: "error", listener: MqttSessionEvents["error"]): unknown;
  subscribeAsync(topic: string): Promise<unknown>;
  publishAsync(topic: string, payload: string | Buffer, options?: IClientPublishOptions): Promise<unknown>;
  publish(topic: string, payload: Buffer): unknown;
  endAsync(): Promise<void>;
}

/** Opens a broker connection; rejects when the broker cannot be reached. */
export type MqttConnector = (brokerUrl: string, options: IClientOptions) => Promise<MqttSession>;

/** Name the gateway announces in its `info` message. */
const presenceName = "twincat-ts";

const connectToBroker: MqttConnector = (brokerUrl, options) => connectAsync(brokerUrl, options, false);

/** An `AdsTransport` that carries AMS packets over ADS-over-MQTT, playing the AMS router's part on the broker. */
export class MqttTransport implements AdsTransport {
  readonly config: MqttConfig;
  readonly #connector: MqttConnector;
  #session: MqttSession | undefined;
  #handlers: AdsTransportHandlers | undefined;
  #deframer = new AmsTcpDeframer();
  #attempt = 0;

  constructor(config: MqttConfig, connector: MqttConnector = connectToBroker) {
    this.config = config;
    this.#connector = connector;
  }

  /** Topic that carries the gateway's retained presence. */
  get infoTopic(): string {
    return `${this.config.topicPrefix}/${this.config.localAmsNetId}/info`;
  }

  /** Topic the PLC sends responses and device notifications to. */
  get responseTopic(): string {
    return `${this.config.topicPrefix}/${this.config.localAmsNetId}/ams/res`;
  }

  /** Topic that carries requests to `amsNetId`. */
  requestTopic(amsNetId: string): string {
    return `${this.config.topicPrefix}/${amsNetId}/ams`;
  }

  /** Joins the broker with an offline last will, subscribes to the response topic and announces itself online. */
  async connect(handlers: AdsTransportHandlers): Promise<void> {
    if (this.#session !== undefined) {
      throw new Error("The MQTT transport is already connected.");
    }

    const attempt = ++this.#attempt;
    const session = await this.#connector(this.config.brokerUrl, this.#clientOptions());
    if (attempt !== this.#attempt) {
      await session.endAsync();
      throw new Error("The MQTT transport was closed while connecting.");
    }

    this.#session = session;
    this.#handlers = handlers;
    this.#deframer = new AmsTcpDeframer();
    session.on("message", (topic, payload) => {
      this.#receive(session, topic, payload);
    });
    session.on("error", (error) => {
      this.#handlerOf(session)?.error(error);
    });
    session.on("close", () => {
      this.#lose(session);
    });
    try {
      await session.subscribeAsync(this.responseTopic);
      await session.publishAsync(this.infoTopic, presenceXml(true), { retain: true, qos: 1 });
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  /** Publishes each complete AMS packet in `data` to its target's request topic. */
  write(data: Buffer): void {
    const session = this.#session;
    if (session === undefined) {
      throw new Error("The MQTT transport is not connected.");
    }

    for (const packet of this.#deframer.push(data)) {
      session.publish(this.requestTopic(targetNetIdOf(packet)), packet);
    }
  }

  /** Announces itself offline and leaves the broker, without reporting the close. */
  async close(): Promise<void> {
    const session = this.#session;
    this.#attempt++;
    this.#session = undefined;
    this.#handlers = undefined;
    if (session === undefined) {
      return;
    }

    try {
      if (session.connected) {
        await session.publishAsync(this.infoTopic, presenceXml(false), { retain: true, qos: 1 });
      }
    } finally {
      await session.endAsync();
    }
  }

  #clientOptions(): IClientOptions {
    const { username, password, tls } = this.config;
    const will = { topic: this.infoTopic, payload: Buffer.from(presenceXml(false)), retain: true, qos: 1 as const };
    return { will, reconnectPeriod: 0, username, password, ...tls };
  }

  #handlerOf(session: MqttSession): AdsTransportHandlers | undefined {
    return session === this.#session ? this.#handlers : undefined;
  }

  #receive(session: MqttSession, topic: string, payload: Buffer): void {
    if (topic !== this.responseTopic) {
      return;
    }

    this.#handlerOf(session)?.data(withAmsTcpHeader(payload));
  }

  #lose(session: MqttSession): void {
    const handlers = this.#handlerOf(session);
    if (handlers === undefined) {
      return;
    }

    this.#session = undefined;
    this.#handlers = undefined;
    handlers.close(false);
  }
}

/** The retained `info` payload that tells ADS-over-MQTT peers whether the gateway is online. */
function presenceXml(online: boolean): string {
  return `<info><online name="${presenceName}" osVersion="0.0.0" osPlatform="0">${String(online)}</online></info>`;
}

/** The AMS NetID in the first six bytes of an AMS header. */
function targetNetIdOf(packet: Buffer): string {
  return Array.from(packet.subarray(0, 6)).join(".");
}
