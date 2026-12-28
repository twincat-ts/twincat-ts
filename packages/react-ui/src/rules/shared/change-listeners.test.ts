import { describe, expect, it, vi } from "vitest";

import { ChangeListeners } from "./change-listeners.ts";

describe("ChangeListeners", () => {
  it("calls each listener until it is removed", () => {
    const listeners = new ChangeListeners();
    const onChange = vi.fn();
    const remove = listeners.add(onChange);

    listeners.notify();
    expect(onChange).toHaveBeenCalledTimes(1);

    remove();
    listeners.notify();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("finishes the round when a listener removes itself", () => {
    const listeners = new ChangeListeners();
    const later = vi.fn();
    const remove = listeners.add(() => {
      remove();
    });
    listeners.add(later);

    listeners.notify();

    expect(later).toHaveBeenCalledTimes(1);
  });
});
