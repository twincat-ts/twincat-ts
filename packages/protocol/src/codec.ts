import { Decoder, Encoder } from "@msgpack/msgpack";

import type { ClientMessage, GatewayMessage } from "./messages.ts";

// A MessagePack integer has no `-0`, so every `number` travels as a float to keep the sign.
const encoder = new Encoder({ useBigInt64: true, ignoreUndefined: true, forceIntegerToFloat: true });
const decoder = new Decoder({ useBigInt64: true });

/** The MessagePack frame for `message`, with `bigint` values as 64-bit integers and `undefined` keys left out. */
export function encode(message: ClientMessage | GatewayMessage): Uint8Array<ArrayBuffer> {
  return encoder.encode(message);
}

/** The value a MessagePack frame holds, unvalidated; 64-bit integers decode as `bigint`. */
export function decode(frame: ArrayBufferView | ArrayBufferLike): unknown {
  return decoder.decode(frame);
}
