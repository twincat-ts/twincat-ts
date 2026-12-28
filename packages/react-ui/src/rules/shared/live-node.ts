import type { NodeMeta, UnreadableMessage } from "@twincat-ts/protocol";

/** Why the gateway could not subscribe a path. */
export type PathUnreadable = Pick<UnreadableMessage, "reason" | "adsError">;

/** When a node's latest value arrived, and whether it arrived since the last (re)subscribe. */
export interface NodeUpdate {
  /** When the value arrived, in ms since the epoch. */
  readonly at: number;
  /** Whether the value arrived since the last (re)subscribe. */
  readonly current: boolean;
}

/** The part of a generated-tree node a row's state is derived from. */
export interface StatusNode {
  /** The symbol path, in the PLC's declared casing. */
  readonly path: string;
  /** Comment and pragmas, with the PLC type name in `type.name`. */
  readonly meta: NodeMeta;
  /** The latest update, or `undefined` before a value arrives; observing it subscribes the path. */
  readonly lastUpdate: NodeUpdate | undefined;
  /** Whether the gateway reports the path, or an enclosing one, as not matching the generated types. */
  readonly mismatched: boolean;
  /** Why the gateway could not subscribe the path, or `undefined` when it has not said so. */
  readonly unreadable: PathUnreadable | undefined;
}

/** A node of the generated tree as a row reads and writes it; every generated node fits. */
export interface LiveNode<T> extends StatusNode {
  /** The live value for the calling view, which re-renders on each change; `undefined` until one arrives. */
  use(): T | undefined;
  /** The latest value outside a view, or `undefined` before one arrives; observing it subscribes the path. */
  readonly value: T | undefined;
  /** Writes `value` to the path; the live value changes only when the gateway reports it back. */
  set(value: T): Promise<void>;
}
