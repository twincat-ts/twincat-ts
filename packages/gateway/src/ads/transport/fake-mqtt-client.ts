import type { IClientOptions, IClientPublishOptions } from "mqtt";

import type { MqttConnector, MqttSession, MqttSessionEvents } from "./mqtt-transport.ts";

/** One message the fake was asked to publish. */
export interface FakePublish {
  /** Topic the message went to. */
  readonly topic: string;
  /** Message body. */
  readonly payload: Buffer;
  /** True for a retained message. */
  readonly retain: boolean;
}

/** One call to the fake's connector. */
export interface FakeConnect {
  /** Broker URL passed to the connector. */
  readonly brokerUrl: string;
  /** Client options passed to the connector. */
  readonly options: IClientOptions;
}

type Listeners = { [Event in keyof MqttSessionEvents]: MqttSessionEvents[Event][] };

/** An in-memory `MqttSession` that records what the transport publishes and lets a test play the broker. */
export class FakeMqttClient implements MqttSession {
  readonly connects: FakeConnect[] = [];
  readonly published: FakePublish[] = [];
  readonly subscriptions: string[] = [];
  connected = false;
  /** Times `endAsync` was called. */
  ends = 0;
  /** When set, the connector rejects with this error. */
  connectError: Error | undefined;
  #listeners: Listeners = { message: [], close: [], error: [] };

  /** A connector that records its arguments and resolves to this fake, or rejects with `connectError`. */
  readonly connect: MqttConnector = (brokerUrl, options) => {
    this.connects.push({ brokerUrl, options });
    if (this.connectError !== undefined) {
      return Promise.reject(this.connectError);
    }

    this.connected = true;
    this.#listeners = { message: [], close: [], error: [] };
    return Promise.resolve(this);
  };

  on<Event extends keyof MqttSessionEvents>(event: Event, listener: MqttSessionEvents[Event]): this {
    this.#listeners[event].push(listener);
    return this;
  }

  subscribeAsync(topic: string): Promise<void> {
    this.subscriptions.push(topic);
    return Promise.resolve();
  }

  publishAsync(topic: string, payload: string | Buffer, options?: IClientPublishOptions): Promise<void> {
    this.published.push({ topic, payload: Buffer.from(payload), retain: options?.retain ?? false });
    return Promise.resolve();
  }

  publish(topic: string, payload: Buffer): this {
    this.published.push({ topic, payload, retain: false });
    return this;
  }

  endAsync(): Promise<void> {
    this.ends++;
    this.drop();
    return Promise.resolve();
  }

  /** Delivers `payload` on `topic` as the broker would. */
  deliver(topic: string, payload: Buffer): void {
    for (const listener of this.#listeners.message) {
      listener(topic, payload);
    }
  }

  /** Fails the connection with `error` as the broker link would. */
  fail(error: Error): void {
    for (const listener of this.#listeners.error) {
      listener(error);
    }
  }

  /** Closes the connection as a lost broker link would. */
  drop(): void {
    this.connected = false;
    for (const listener of this.#listeners.close) {
      listener();
    }
  }
}
