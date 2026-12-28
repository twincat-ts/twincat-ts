import type { ClientMessage } from "@twincat-ts/protocol";

/** A decoded frame that is not a `ClientMessage`. */
export class MalformedMessageError extends Error {
  override readonly name = "MalformedMessageError";
}

/** The `ClientMessage` a decoded frame holds; throws `MalformedMessageError` when it holds anything else. */
export function parseClientMessage(frame: unknown): ClientMessage {
  if (!isRecord(frame)) {
    throw new MalformedMessageError("A client frame must hold a map.");
  }

  const op = frame.op;
  switch (op) {
    case "subscribe":
    case "unsubscribe":
      return { op, paths: pathList(frame.paths) };
    case "read":
      return { op, id: requestId(frame.id), path: path(frame.path) };
    case "write":
      if (!("value" in frame)) {
        throw new MalformedMessageError("A write must carry a value.");
      }

      return { op, id: requestId(frame.id), path: path(frame.path), value: frame.value };
    case "ping":
      return { op, t: clockTime(frame.t) };
    default:
      throw new MalformedMessageError(`"${String(op)}" is not a client op.`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pathList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw new MalformedMessageError("`paths` must be a list.");
  }

  const items: unknown[] = value;
  if (!items.every(isString)) {
    throw new MalformedMessageError("`paths` must hold only strings.");
  }

  return items;
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function path(value: unknown): string {
  if (typeof value !== "string") {
    throw new MalformedMessageError("`path` must be a string.");
  }

  return value;
}

function requestId(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new MalformedMessageError("`id` must be a finite number.");
  }

  return value;
}

function clockTime(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new MalformedMessageError("`t` must be a finite number.");
  }

  return value;
}
