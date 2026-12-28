import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PendingRequests } from "./pending-requests.ts";

describe("PendingRequests", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives each request its own id", () => {
    const requests = new PendingRequests(1000);

    const first = requests.open();
    const second = requests.open();

    expect(first.id).not.toBe(second.id);
    expect(requests.size).toBe(2);
  });

  it("settles the request whose id the result carries", async () => {
    const requests = new PendingRequests(1000);
    const first = requests.open();
    const second = requests.open();

    const matched = requests.settle({ op: "result", id: second.id, value: 7 });

    expect(matched).toBe(true);
    await expect(second.promise).resolves.toBe(7);
    expect(requests.size).toBe(1);

    requests.settle({ op: "result", id: first.id, value: 3 });
    await expect(first.promise).resolves.toBe(3);
  });

  it("rejects with the gateway's error", async () => {
    const requests = new PendingRequests(1000);
    const request = requests.open();

    requests.settle({ op: "result", id: request.id, error: "Symbol not found." });

    await expect(request.promise).rejects.toThrow("Symbol not found.");
  });

  it("ignores a result for an unknown id", () => {
    const requests = new PendingRequests(1000);
    requests.open();

    const matched = requests.settle({ op: "result", id: 99, value: 1 });

    expect(matched).toBe(false);
    expect(requests.size).toBe(1);
  });

  it("rejects a request whose result does not arrive in time", async () => {
    const requests = new PendingRequests(1000);
    const request = requests.open();
    const settled = expect(request.promise).rejects.toThrow("within 1000 ms");

    vi.advanceTimersByTime(999);
    expect(requests.size).toBe(1);

    vi.advanceTimersByTime(1);
    await settled;
    expect(requests.size).toBe(0);
  });

  it("ignores a result that arrives after the timeout", async () => {
    const requests = new PendingRequests(1000);
    const request = requests.open();
    const settled = expect(request.promise).rejects.toThrow("within 1000 ms");
    vi.advanceTimersByTime(1000);
    await settled;

    const matched = requests.settle({ op: "result", id: request.id, value: 1 });

    expect(matched).toBe(false);
  });

  it("rejects every open request at once", async () => {
    const requests = new PendingRequests(1000);
    const first = requests.open();
    const second = requests.open();

    requests.rejectAll(new Error("Connection lost."));

    await expect(first.promise).rejects.toThrow("Connection lost.");
    await expect(second.promise).rejects.toThrow("Connection lost.");
    expect(requests.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
