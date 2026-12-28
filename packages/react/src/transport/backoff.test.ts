import { describe, expect, it } from "vitest";

import { Backoff } from "./backoff.ts";

describe("Backoff", () => {
  it("doubles from the initial delay by default", () => {
    const backoff = new Backoff();

    const delays = [backoff.next(), backoff.next(), backoff.next(), backoff.next()];

    expect(delays).toEqual([250, 500, 1000, 2000]);
  });

  it("stops growing at the ceiling", () => {
    const backoff = new Backoff({ initialMs: 100, maxMs: 300, factor: 3 });

    const delays = [backoff.next(), backoff.next(), backoff.next(), backoff.next()];

    expect(delays).toEqual([100, 300, 300, 300]);
  });

  it("starts over after a reset", () => {
    const backoff = new Backoff({ initialMs: 100 });
    backoff.next();
    backoff.next();
    expect(backoff.attempt).toBe(2);

    backoff.reset();

    expect(backoff.attempt).toBe(0);
    expect(backoff.next()).toBe(100);
  });
});
