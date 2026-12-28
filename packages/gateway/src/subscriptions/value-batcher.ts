import type { ReadableMessage, UnreadableMessage } from "@twincat-ts/protocol";

import type { ValueSink, ValuesMessage, ValueUpdate } from "./path-subscription.ts";

/** Sends one `values`, `unreadable` or `readable` message to a client. */
export type FrameSender = (message: ValuesMessage | UnreadableMessage | ReadableMessage) => void;

/**
 * Gathers one client's updates over a notification cycle and sends them as one `values` frame.
 * A path updated twice in one cycle is sent once, with its latest value.
 */
export class ValueBatcher implements ValueSink {
  private readonly send: FrameSender;
  private readonly cycleTimeMs: number;
  private readonly pending = new Map<string, ValueUpdate>();
  private timer: NodeJS.Timeout | undefined;

  /**
   * @param send Receives each frame.
   * @param cycleTimeMs Length of the cycle that starts with the first update after a frame.
   */
  constructor(send: FrameSender, cycleTimeMs: number) {
    this.send = send;
    this.cycleTimeMs = cycleTimeMs;
  }

  /** Number of paths waiting for the next frame. */
  get pendingCount(): number {
    return this.pending.size;
  }

  push(update: ValueUpdate): void {
    this.pending.set(update.path, update);
    if (this.timer !== undefined) {
      return;
    }

    this.timer = setTimeout(() => {
      this.flush();
    }, this.cycleTimeMs);
  }

  /** Sends `message` at once, after the gathered updates, since a live update the client receives later would clear it. */
  unreadable(message: UnreadableMessage): void {
    this.flush();
    this.send(message);
  }

  /** Sends `message` at once, after the gathered updates, in the order the path's news happened. */
  readable(message: ReadableMessage): void {
    this.flush();
    this.send(message);
  }

  /** Sends the gathered updates now as one frame; sends nothing when there are none. */
  flush(): void {
    this.cancelTimer();
    if (this.pending.size === 0) {
      return;
    }

    const updates = [...this.pending.values()];
    this.pending.clear();
    this.send({ op: "values", updates });
  }

  /** Drops the gathered updates without sending them, as when the client leaves. */
  dispose(): void {
    this.cancelTimer();
    this.pending.clear();
  }

  private cancelTimer(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
