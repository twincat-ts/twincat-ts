import type { GatewayConfigInput, MqttConfigInput, MqttTlsConfig, TargetConfigInput } from "./config.ts";
import type { ListenOptions } from "./server/gateway-server.ts";

/** Every field of `T`, so a field added to a config type has to be added here. */
type FieldsOf<T> = Record<keyof T, true>;

const configFields: FieldsOf<GatewayConfigInput> = {
  target: true,
  layoutPath: true,
  cycleTimeMs: true,
  listen: true,
  transport: true,
  mqtt: true,
};

const targetFields: FieldsOf<TargetConfigInput> = { name: true, amsNetId: true, adsPort: true };

const listenFields: FieldsOf<ListenOptions> = { host: true, port: true, allowedOrigins: true };

const mqttFields: FieldsOf<MqttConfigInput> = {
  brokerUrl: true,
  localAmsNetId: true,
  localAdsPort: true,
  topicPrefix: true,
  username: true,
  password: true,
  tls: true,
};

const tlsFields: FieldsOf<MqttTlsConfig> = { ca: true, cert: true, key: true, rejectUnauthorized: true };

/**
 * The config a JSON file's `text` holds, before its defaults are filled in.
 * Throws on an unknown field, because a misspelled one would silently leave its default in place.
 */
export function parseConfigFile(text: string): GatewayConfigInput {
  const config: unknown = JSON.parse(text);
  requireFields(config, configFields, "The config");
  checkSection(config.target, targetFields, "target");
  checkSection(config.listen, listenFields, "listen");
  checkSection(config.mqtt, mqttFields, "mqtt");
  checkSection(config.mqtt?.tls, tlsFields, "mqtt.tls");
  return config;
}

/** Checks the fields of a section, which the config may leave out. */
function checkSection<T>(section: T | undefined, fields: FieldsOf<T>, name: string): void {
  if (section !== undefined) {
    requireFields(section, fields, name);
  }
}

/** Throws unless `value` is an object that holds only the known `fields`; `name` says where it is. */
function requireFields<T>(value: unknown, fields: FieldsOf<T>, name: string): asserts value is T {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${name} is not an object.`);
  }

  const unknown = Object.keys(value).find((field) => !Object.hasOwn(fields, field));
  if (unknown !== undefined) {
    throw new Error(`${name} has an unknown field "${unknown}". It takes ${Object.keys(fields).join(", ")}.`);
  }
}
