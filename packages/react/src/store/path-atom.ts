import type { UnreadableMessage } from "@twincat-ts/protocol";
import { createAtom, type IAtom } from "mobx";

import { catchUpSeq } from "../transport/catch-up-reads.ts";

/** Why the gateway could not subscribe a path. */
export type PathUnreadable = Pick<UnreadableMessage, "reason" | "adsError">;

/** When the store received a value, in which gateway session and in which PLC run phase. */
export interface Receipt {
  /** [ms since the epoch] When the store received the value. */
  readonly at: number;
  /** The store's gateway session at that moment; it advances on each `hello`. */
  readonly session: number;
  /** The store's run phase at that moment; it advances each time the PLC moves between `run` and `stop` or `offline`. */
  readonly runPhase: number;
}

/** A value the gateway delivered for a path; a path with no sample has received nothing yet. */
export interface Sample extends Receipt {
  /** The value in the shape of the path's generated type. */
  readonly value: unknown;
}

/** Receives a path when it gains its first observer and when it loses its last. */
export interface Subscriber {
  /** Starts gateway updates for `path`. */
  subscribe(path: string): void;

  /** Stops gateway updates for `path`. */
  unsubscribe(path: string): void;
}

/** One path's latest value, held in a MobX atom whose first observer subscribes and whose last unsubscribes. */
export class PathAtom {
  /** The symbol path, as the gateway keys it. */
  readonly path: string;
  readonly #atom: IAtom;
  #sample: Sample | undefined = undefined;
  #unreadable: PathUnreadable | undefined = undefined;
  #seq = Number.NEGATIVE_INFINITY;
  #observed = false;

  constructor(path: string, subscriber: Subscriber) {
    this.path = path;
    this.#atom = createAtom(
      path,
      () => {
        this.#observed = true;
        subscriber.subscribe(path);
      },
      () => {
        this.#observed = false;
        subscriber.unsubscribe(path);
      },
    );
  }

  /** The latest value received, or `undefined` when none has arrived; reading it observes the path. */
  get sample(): Sample | undefined {
    this.#atom.reportObserved();
    return this.#sample;
  }

  /** Why the gateway could not subscribe the path, or `undefined` when it has not said so; reading it observes the path. */
  get unreadable(): PathUnreadable | undefined {
    this.#atom.reportObserved();
    return this.#unreadable;
  }

  /**
   * Stores `value` with its `receipt`, unless nothing observes the path or `seq` is older than the stored one; returns whether it was stored.
   * A live update clears `unreadable`; a catch-up value leaves it, since a read says nothing about the notification.
   */
  accept(seq: number, value: unknown, receipt: Receipt): boolean {
    if (!this.#observed || seq < this.#seq) {
      return false;
    }

    this.#seq = seq;
    this.#sample = { value, at: receipt.at, session: receipt.session, runPhase: receipt.runPhase };
    if (seq !== catchUpSeq) {
      this.#unreadable = undefined;
    }

    this.#atom.reportChanged();
    return true;
  }

  /** Records why the gateway could not subscribe the path, unless nothing observes it. */
  markUnreadable(unreadable: PathUnreadable): void {
    if (!this.#observed) {
      return;
    }

    this.#unreadable = unreadable;
    this.#atom.reportChanged();
  }

  /** Forgets why the gateway could not subscribe the path, as when its notification opens or a new session subscribes it afresh. */
  clearUnreadable(): void {
    if (this.#unreadable === undefined) {
      return;
    }

    this.#unreadable = undefined;
    this.#atom.reportChanged();
  }

  /** Accepts the next value whatever its `seq`, for a gateway session whose numbering starts over or a catch-up read after a re-open. */
  restartSequence(): void {
    this.#seq = Number.NEGATIVE_INFINITY;
  }

  /** Forgets the value, its receipt, its `seq` and `unreadable`, so the path reads as never received. */
  clear(): void {
    this.restartSequence();
    this.clearUnreadable();
    if (this.#sample === undefined) {
      return;
    }

    this.#sample = undefined;
    this.#atom.reportChanged();
  }
}
