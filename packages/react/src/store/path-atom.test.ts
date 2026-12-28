import { autorun, reaction } from "mobx";
import { describe, expect, it } from "vitest";

import { catchUpSeq } from "../transport/catch-up-reads.ts";
import { PathAtom, type Receipt, type Subscriber } from "./path-atom.ts";

class RecordingSubscriber implements Subscriber {
  readonly calls: string[] = [];

  subscribe(path: string): void {
    this.calls.push(`subscribe ${path}`);
  }

  unsubscribe(path: string): void {
    this.calls.push(`unsubscribe ${path}`);
  }
}

function observe(atom: PathAtom): () => void {
  return reaction(
    () => atom.sample,
    () => undefined,
  );
}

function receipt(at: number, session = 0, runPhase = 0): Receipt {
  return { at, session, runPhase };
}

describe("PathAtom", () => {
  it("subscribes on its first observer and unsubscribes on its last", () => {
    const subscriber = new RecordingSubscriber();
    const atom = new PathAtom("MAIN.speed", subscriber);

    const stopFirst = observe(atom);
    const stopSecond = observe(atom);
    expect(subscriber.calls).toEqual(["subscribe MAIN.speed"]);

    stopFirst();
    expect(subscriber.calls).toEqual(["subscribe MAIN.speed"]);

    stopSecond();
    expect(subscriber.calls).toEqual(["subscribe MAIN.speed", "unsubscribe MAIN.speed"]);
  });

  it("holds no sample until a value arrives", () => {
    const atom = new PathAtom("MAIN.speed", new RecordingSubscriber());
    const stop = observe(atom);

    expect(atom.sample).toBeUndefined();

    atom.accept(1, 0, receipt(100, 2));
    expect(atom.sample).toEqual({ value: 0, at: 100, session: 2, runPhase: 0 });

    stop();
  });

  it("drops a value whose seq is older than the stored one", () => {
    const atom = new PathAtom("MAIN.speed", new RecordingSubscriber());
    const stop = observe(atom);

    expect(atom.accept(5, "new", receipt(100))).toBe(true);
    expect(atom.accept(4, "old", receipt(200, 1))).toBe(false);
    expect(atom.sample).toEqual({ value: "new", at: 100, session: 0, runPhase: 0 });

    expect(atom.accept(5, "same", receipt(300))).toBe(true);
    expect(atom.sample).toEqual({ value: "same", at: 300, session: 0, runPhase: 0 });

    stop();
  });

  it("records the receipt of an equal value", () => {
    const atom = new PathAtom("MAIN.speed", new RecordingSubscriber());
    const stop = observe(atom);
    atom.accept(1, 7, receipt(100));
    const first = atom.sample;

    expect(atom.accept(2, 7, receipt(250, 1))).toBe(true);
    expect(atom.sample).toEqual({ value: 7, at: 250, session: 1, runPhase: 0 });
    expect(atom.sample).not.toBe(first);

    stop();
  });

  it("stores the run phase of its receipt", () => {
    const atom = new PathAtom("MAIN.speed", new RecordingSubscriber());
    const stop = observe(atom);

    atom.accept(1, 7, receipt(100, 1, 3));
    expect(atom.sample).toEqual({ value: 7, at: 100, session: 1, runPhase: 3 });

    stop();
  });

  it("drops values while nothing observes it", () => {
    const atom = new PathAtom("MAIN.speed", new RecordingSubscriber());

    expect(atom.accept(1, 3, receipt(100))).toBe(false);
    expect(atom.sample).toBeUndefined();
  });

  it("notifies observers when a value arrives, equal or not", () => {
    const atom = new PathAtom("MAIN.speed", new RecordingSubscriber());
    const seen: unknown[] = [];
    const stop = autorun(() => {
      seen.push(atom.sample?.value);
    });

    atom.accept(1, 7, receipt(100));
    atom.accept(2, 7, receipt(200));
    expect(seen).toEqual([undefined, 7, 7]);

    stop();
  });

  it("accepts any seq after a restart", () => {
    const atom = new PathAtom("MAIN.speed", new RecordingSubscriber());
    const stop = observe(atom);
    atom.accept(9, "before", receipt(100));

    atom.restartSequence();
    expect(atom.accept(0, "after", receipt(200, 1))).toBe(true);
    expect(atom.sample).toEqual({ value: "after", at: 200, session: 1, runPhase: 0 });

    stop();
  });

  it("reads as never received after clear", () => {
    const atom = new PathAtom("MAIN.speed", new RecordingSubscriber());
    const stop = observe(atom);
    atom.accept(9, 1, receipt(100));

    atom.clear();
    expect(atom.sample).toBeUndefined();

    expect(atom.accept(1, 2, receipt(200))).toBe(true);
    expect(atom.sample).toEqual({ value: 2, at: 200, session: 0, runPhase: 0 });

    stop();
  });

  it("reports unreadable until a stored live update clears it", () => {
    const atom = new PathAtom("MAIN.speed", new RecordingSubscriber());
    const stop = observe(atom);
    atom.accept(5, 1, receipt(100));

    atom.markUnreadable({ reason: "No target.", adsError: 1796 });
    expect(atom.unreadable).toEqual({ reason: "No target.", adsError: 1796 });
    expect(atom.sample?.value).toBe(1);

    expect(atom.accept(4, 2, receipt(150))).toBe(false);
    expect(atom.unreadable).toBeDefined();

    atom.accept(6, 3, receipt(200));
    expect(atom.unreadable).toBeUndefined();

    stop();
  });

  it("stores a catch-up value without clearing unreadable, telling observers", () => {
    const atom = new PathAtom("MAIN.speed", new RecordingSubscriber());
    const seen: unknown[] = [];
    const stop = autorun(() => {
      seen.push(atom.sample?.value);
    });
    atom.markUnreadable({ reason: "No target." });

    expect(atom.accept(catchUpSeq, 1, receipt(100))).toBe(true);

    expect(atom.unreadable).toEqual({ reason: "No target." });
    expect(seen.at(-1)).toBe(1);
    stop();
  });

  it("drops unreadable while nothing observes the path", () => {
    const atom = new PathAtom("MAIN.speed", new RecordingSubscriber());

    atom.markUnreadable({ reason: "No target." });

    expect(atom.unreadable).toBeUndefined();
  });

  it("clears unreadable on clearUnreadable and clear, telling observers", () => {
    const atom = new PathAtom("MAIN.speed", new RecordingSubscriber());
    const seen: unknown[] = [];
    const stop = autorun(() => {
      seen.push(atom.unreadable?.reason);
    });

    atom.markUnreadable({ reason: "first" });
    atom.clearUnreadable();
    atom.markUnreadable({ reason: "second" });
    atom.clear();

    expect(seen).toEqual([undefined, "first", undefined, "second", undefined]);
    stop();
  });
});
