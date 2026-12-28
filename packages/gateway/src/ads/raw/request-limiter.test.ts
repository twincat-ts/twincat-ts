import { describe, expect, it } from "vitest";

import { RequestLimiter } from "./request-limiter.ts";

/** A call the test settles by hand, recording when it starts. */
class HeldCall {
  /** True once the limiter has started the call. */
  started = false;
  readonly #outcome = Promise.withResolvers<string>();
  readonly #name: string;

  constructor(name: string) {
    this.#name = name;
  }

  /** Starts the call; the limiter invokes this. */
  readonly start = (): Promise<string> => {
    this.started = true;
    return this.#outcome.promise;
  };

  resolve(): void {
    this.#outcome.resolve(this.#name);
  }

  reject(): void {
    this.#outcome.reject(new Error(`${this.#name} failed.`));
  }
}

/** Lets every queued promise callback run. */
async function flush(): Promise<void> {
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
}

describe("RequestLimiter", () => {
  it("never has more calls in flight than its limit", async () => {
    const limiter = new RequestLimiter(3);
    const calls = Array.from({ length: 10 }, (_, index) => new HeldCall(`call ${String(index)}`));
    let peak = 0;
    const runs = calls.map((call) =>
      limiter.run(() => {
        peak = Math.max(peak, limiter.inFlight);
        return call.start();
      }),
    );
    await flush();

    expect(calls.filter((call) => call.started)).toHaveLength(3);
    expect(limiter.queued).toBe(7);

    for (const call of calls) {
      call.resolve();
      await flush();
    }

    await Promise.all(runs);
    expect(peak).toBe(3);
    expect(limiter.inFlight).toBe(0);
  });

  it("starts queued calls first in, first out", async () => {
    const limiter = new RequestLimiter(1);
    const started: string[] = [];
    const first = new HeldCall("first");
    const running = limiter.run(first.start);
    const queued = ["second", "third", "fourth"].map((name) =>
      limiter.run(() => {
        started.push(name);
        return Promise.resolve(name);
      }),
    );

    first.resolve();

    await expect(running).resolves.toBe("first");
    await expect(Promise.all(queued)).resolves.toEqual(["second", "third", "fourth"]);
    expect(started).toEqual(["second", "third", "fourth"]);
  });

  it("frees a slot when a call rejects, and passes the rejection on", async () => {
    const limiter = new RequestLimiter(1);
    const failing = new HeldCall("failing");
    const next = new HeldCall("next");
    const failed = limiter.run(failing.start);
    const following = limiter.run(next.start);

    failing.reject();

    await expect(failed).rejects.toThrow("failing failed.");
    await flush();
    expect(next.started).toBe(true);

    next.resolve();

    await expect(following).resolves.toBe("next");
  });

  it("frees a slot when a call throws before returning a promise", async () => {
    const limiter = new RequestLimiter(1);

    const thrown = limiter.run(() => {
      throw new Error("thrown");
    });

    await expect(thrown).rejects.toThrow("thrown");
    expect(limiter.inFlight).toBe(0);
  });

  it("starts a call at once while a slot is free", () => {
    const limiter = new RequestLimiter(2);
    const call = new HeldCall("call");

    void limiter.run(call.start);

    expect(call.started).toBe(true);
    expect(limiter.inFlight).toBe(1);
  });

  it("resolves idle once every call in flight and queued has settled", async () => {
    const limiter = new RequestLimiter(1);
    const first = new HeldCall("first");
    const second = new HeldCall("second");
    void limiter.run(first.start);
    void limiter.run(second.start);
    let idle = false;
    void limiter.idle().then(() => {
      idle = true;
    });

    first.resolve();
    await flush();

    expect(idle).toBe(false);

    second.resolve();
    await flush();

    expect(idle).toBe(true);
    await expect(limiter.idle()).resolves.toBeUndefined();
  });

  it.each([0, -1, 1.5, Number.NaN])("rejects a limit of %s", (limit) => {
    expect(() => new RequestLimiter(limit)).toThrow(RangeError);
  });
});
