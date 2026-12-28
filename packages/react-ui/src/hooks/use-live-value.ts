import { useMemo, useSyncExternalStore } from "react";

import type { LiveNode } from "../rules/shared/live-node.ts";
import { LiveReading } from "../rules/shared/live-reading.ts";
import { LiveStatus } from "./live-status.ts";

/** The live value of `node` with its row state, update time and why writes are off, re-rendering on each change. */
export function useLiveValue<T>(node: LiveNode<T>): LiveReading<T> {
  const value = node.use();
  const status = useMemo(() => new LiveStatus(node), [node]);
  const current = useSyncExternalStore(status.subscribe, status.read);
  return useMemo(() => new LiveReading(value, current), [value, current]);
}
