import type { SubscriptionMessage } from "../transport/transport.ts";
import type { Subscriber } from "./path-atom.ts";

/** Collects the subscribe and unsubscribe calls made in one tick and sends each kind as one message. */
export class SubscriptionBatch implements Subscriber {
  readonly #send: (message: SubscriptionMessage) => void;
  readonly #onReleased: (paths: readonly string[]) => void;
  readonly #subscribes = new Set<string>();
  readonly #unsubscribes = new Set<string>();
  #scheduled = false;

  /**
   * @param send Delivers one batched message to the gateway.
   * @param onReleased Receives the paths of each sent `unsubscribe`, after it is sent.
   */
  constructor(
    send: (message: SubscriptionMessage) => void,
    onReleased: (paths: readonly string[]) => void,
  ) {
    this.#send = send;
    this.#onReleased = onReleased;
  }

  /** Queues `path` for the next `subscribe`, or cancels its pending `unsubscribe`. */
  subscribe(path: string): void {
    if (!this.#unsubscribes.delete(path)) {
      this.#subscribes.add(path);
    }

    this.#schedule();
  }

  /** Queues `path` for the next `unsubscribe`, or cancels its pending `subscribe`. */
  unsubscribe(path: string): void {
    if (!this.#subscribes.delete(path)) {
      this.#unsubscribes.add(path);
    }

    this.#schedule();
  }

  #schedule(): void {
    if (this.#scheduled) {
      return;
    }

    this.#scheduled = true;
    queueMicrotask(() => {
      this.#flush();
    });
  }

  #flush(): void {
    this.#scheduled = false;
    const subscribes = [...this.#subscribes];
    const unsubscribes = [...this.#unsubscribes];
    this.#subscribes.clear();
    this.#unsubscribes.clear();

    if (subscribes.length > 0) {
      this.#send({ op: "subscribe", paths: subscribes });
    }

    if (unsubscribes.length > 0) {
      this.#send({ op: "unsubscribe", paths: unsubscribes });
      this.#onReleased(unsubscribes);
    }
  }
}
