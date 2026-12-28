import { observable, onBecomeObserved, onBecomeUnobserved, runInAction } from "mobx";
import { describe, expect, it, vi } from "vitest";

import { observe } from "./observe.ts";

describe("observe", () => {
  it("calls back when the result of read changes, and not before", () => {
    const box = observable.box(1);
    const onChange = vi.fn();

    const stop = observe(() => box.get(), onChange);
    expect(onChange).not.toHaveBeenCalled();

    runInAction(() => {
      box.set(2);
    });
    expect(onChange).toHaveBeenCalledTimes(1);

    stop();
  });

  it("does not call back when a change leaves the result equal", () => {
    const box = observable.box(1);
    const onChange = vi.fn();

    const stop = observe(() => box.get() > 0, onChange);
    runInAction(() => {
      box.set(2);
    });

    expect(onChange).not.toHaveBeenCalled();
    stop();
  });

  it("keeps what read touches observed until the stop call", () => {
    const box = observable.box(1);
    const seen: string[] = [];
    onBecomeObserved(box, () => seen.push("observed"));
    onBecomeUnobserved(box, () => seen.push("unobserved"));

    const stop = observe(() => box.get(), () => undefined);
    expect(seen).toEqual(["observed"]);

    stop();
    expect(seen).toEqual(["observed", "unobserved"]);
  });

  it("stops calling back after the stop call", () => {
    const box = observable.box(1);
    const onChange = vi.fn();

    const stop = observe(() => box.get(), onChange);
    stop();
    runInAction(() => {
      box.set(2);
    });

    expect(onChange).not.toHaveBeenCalled();
  });
});
