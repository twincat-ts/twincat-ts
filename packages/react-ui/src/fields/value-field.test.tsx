// @vitest-environment jsdom
import { PlcConnection } from "@twincat-ts/react";
import { act, cleanup, fireEvent, render, renderHook, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useLiveValue } from "../hooks/use-live-value.ts";
import { useWriteOff } from "../hooks/use-write-off.ts";
import { FreeEntry } from "../rules/shared/free-entry.ts";
import type { LiveNode } from "../rules/shared/live-node.ts";
import { Preset } from "../rules/shared/preset.ts";
import { ReadOnlyMarks } from "../rules/shared/read-only-marks.ts";
import { mismatchText, noValueText } from "../rules/shared/row-state.ts";
import { SLOW_AFTER_MS } from "../rules/shared/write-model.ts";
import { WriteStatus } from "../rules/shared/write-status.ts";
import { connectFakePlc, holdWrites } from "./testing/fake-plc.ts";
import { decimal, smallParser, tooLarge } from "./testing/values.ts";
import { ValueField } from "./value-field.tsx";

/** The reason the package gives right now for `node`. */
function reasonOf(node: LiveNode<number>): string | undefined {
  const { result, unmount } = renderHook(() => useLiveValue(node));
  const reason = result.current.disabledReason;
  unmount();
  return reason;
}

/** The text of the element `control`'s `aria-describedby` names last. */
function descriptionOf(control: HTMLElement): string | null | undefined {
  const ids = control.getAttribute("aria-describedby")?.split(" ") ?? [];
  return document.getElementById(ids.at(-1) ?? "")?.textContent;
}

describe("ValueField on plain HTML", () => {
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    PlcConnection.current?.close();
  });

  it("shows no value and every control off while Waiting", () => {
    const { plc } = connectFakePlc();
    const view = render(<ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} presets={[new Preset("min", 0)]} />);
    const reason = reasonOf(plc.MAIN.speed);

    expect(view.getByRole("img", { name: "State: Waiting" })).toBeTruthy();
    expect(view.getByText(noValueText)).toBeTruthy();
    expect(reason).toBeDefined();

    const min = view.getByRole("button", { name: /^Write min/ });
    const input = view.getByRole("textbox", { name: "New value for MAIN.speed" });

    expect(min.getAttribute("aria-disabled")).toBe("true");
    expect(min.getAttribute("title")).toBe(reason);
    expect(descriptionOf(min)).toBe(reason);
    expect(input.getAttribute("aria-disabled")).toBe("true");
    expect(input.hasAttribute("readonly")).toBe(true);
    expect(descriptionOf(input)).toBe(reason);
  });

  it("shows the value and byte view once Live, and writes a preset and an entry", async () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(<ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} presets={[new Preset("max", 100)]} />);

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 3);
    });
    expect(view.getByRole("img", { name: "State: Live" })).toBeTruthy();
    expect(view.getByText("3")).toBeTruthy();
    expect(view.getByText("16#3")).toBeTruthy();

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: /^Write max/ }));
      await Promise.resolve();
    });
    expect(gateway.writes).toEqual([100]);

    fireEvent.change(view.getByRole("textbox"), { target: { value: "7" } });
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Write 7 to MAIN.speed" }));
      await Promise.resolve();
    });
    expect(gateway.writes).toEqual([100, 7]);

    fireEvent.change(view.getByRole("textbox"), { target: { value: "8" } });
    await act(async () => {
      fireEvent.submit(view.getByRole("textbox").closest("form") as HTMLFormElement);
      await Promise.resolve();
    });
    expect(gateway.writes).toEqual([100, 7, 8]);
  });

  it("keeps a Stale value with its time and turns writes off, dropping edits", () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(<ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} />);

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 3);
    });
    fireEvent.change(view.getByRole("textbox"), { target: { value: "7" } });
    act(() => {
      gateway.emit({ op: "status", plc: "stop", mismatched: [] });
    });

    const reason = reasonOf(plc.MAIN.speed);
    const write = view.getByRole("button", { name: "Write 7 to MAIN.speed" });

    expect(view.getByRole("img", { name: /^State: Stale, as of / })).toBeTruthy();
    expect(view.getByText("3").closest("p")?.getAttribute("data-stale")).toBe("true");
    expect(write.getAttribute("title")).toBe(reason);

    fireEvent.click(write);
    fireEvent.submit(view.getByRole("textbox").closest("form") as HTMLFormElement);
    fireEvent.change(view.getByRole("textbox"), { target: { value: "8" } });

    expect(gateway.writes).toEqual([]);
    expect((view.getByRole("textbox") as HTMLInputElement).value).toBe("7");
  });

  it("hides the value and the controls while Mismatch", () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(<ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} />);

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 3);
      gateway.emit({ op: "status", plc: "run", mismatched: ["MAIN.speed"] });
    });

    expect(view.getByRole("img", { name: "State: Mismatch" })).toBeTruthy();
    expect(view.getByText(mismatchText)).toBeTruthy();
    expect(view.queryByRole("textbox")).toBeNull();
    expect(view.queryByRole("button")).toBeNull();
  });

  it("shows why a path is Unreadable in the value's place and its name", () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(<ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} />);

    act(() => {
      gateway.startSession();
      gateway.emit({ op: "unreadable", path: "MAIN.speed", reason: "denied", adsError: 1793 });
    });

    expect(view.getByRole("img", { name: "State: Unreadable, Can't read: denied" })).toBeTruthy();
    expect(view.getByText("Can't read: denied (ADS 1793)")).toBeTruthy();
    expect(view.getByRole("textbox").getAttribute("aria-disabled")).toBe("true");
  });

  it("shows an entry error inline, describes the input with it, and keeps it off Write's hover text", () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(<ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} />);

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 3);
    });
    const input = view.getByRole("textbox");
    fireEvent.change(input, { target: { value: "200" } });
    fireEvent.blur(input);

    const write = view.getByRole("button", { name: "Write to MAIN.speed" });
    const note = view.getByText(tooLarge, { selector: "[data-part='entry-note']" });

    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(note.id);
    expect(note.getAttribute("data-error")).toBe("true");
    expect(write.getAttribute("aria-disabled")).toBe("true");
    expect(write.hasAttribute("title")).toBe(false);
    expect(descriptionOf(write)).toBe(tooLarge);
  });

  it("holds an entry error back while the user types, and shows it on Enter", () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(<ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} />);

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 3);
    });
    const input = view.getByRole("textbox");
    const noteText = () => view.container.querySelector("[data-part='entry-note']")?.textContent;

    fireEvent.change(input, { target: { value: "200" } });
    expect(noteText()).toBeUndefined();
    expect(input.hasAttribute("aria-invalid")).toBe(false);

    fireEvent.submit(input.closest("form") as HTMLFormElement);
    expect(noteText()).toContain(tooLarge);
    expect(gateway.writes).toEqual([]);

    fireEvent.change(input, { target: { value: "2000" } });
    expect(noteText()).toBeUndefined();
  });

  it("gives Write no hover text for an empty entry, only a description", () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(<ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} />);

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 3);
    });

    const write = view.getByRole("button", { name: "Write to MAIN.speed" });

    expect(write.hasAttribute("title")).toBe(false);
    expect(descriptionOf(write)).toBe(new FreeEntry("", smallParser).blockedReason);
  });

  it("shows a slow write in flight, with Write off and described but with no hover text", () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(<ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} />);
    holdWrites(gateway);

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 3);
    });
    fireEvent.change(view.getByRole("textbox"), { target: { value: "7" } });
    vi.useFakeTimers();
    fireEvent.click(view.getByRole("button", { name: "Write 7 to MAIN.speed" }));
    expect(view.queryByText("Sending →")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(SLOW_AFTER_MS);
    });

    const write = view.getByRole("button", { name: "Write 7 to MAIN.speed" });
    const { result } = renderHook(() => useWriteOff(undefined, WriteStatus.slow(0)));

    expect(view.getByText("Sending →").textContent).toContain("7");
    expect(write.getAttribute("aria-disabled")).toBe("true");
    expect(write.hasAttribute("title")).toBe(false);
    expect(descriptionOf(write)).toBe(result.current.reason);
  });

  it("drops a click and Enter while off, though the gateway would take them", () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(<ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} />);
    holdWrites(gateway);

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 3);
    });
    fireEvent.change(view.getByRole("textbox"), { target: { value: "7" } });
    fireEvent.click(view.getByRole("button", { name: "Write 7 to MAIN.speed" }));
    expect(gateway.writes).toEqual([7]);

    fireEvent.click(view.getByRole("button", { name: "Write 7 to MAIN.speed" }));
    fireEvent.submit(view.getByRole("textbox").closest("form") as HTMLFormElement);
    expect(gateway.writes).toEqual([7]);
  });

  it("shows a failed write until dismissed, and dismissing keeps focus on a control", async () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(<ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} presets={[new Preset("max", 100)]} />);
    gateway.write = () => Promise.reject(new Error("ADS error 1793"));

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 3);
    });
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: /^Write max/ }));
      await Promise.resolve();
      await Promise.resolve();
    });

    const line = view.getByText(/ADS error 1793/);
    const dismiss = within(line).getByRole("button", { name: /^Dismiss: / });

    expect(line.getAttribute("data-phase")).toBe("failed");
    expect(dismiss.getAttribute("data-intent")).toBe("dismiss");

    dismiss.focus();
    fireEvent.click(dismiss);

    expect(view.queryByText(/ADS error 1793/)).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
  });

  it("draws no write controls without a parser", () => {
    const { plc } = connectFakePlc();
    const view = render(<ValueField node={plc.MAIN.speed} formatter={decimal} label="Speed" className="row" />);

    expect(view.getByText("Speed").parentElement?.className).toBe("row");
    expect(view.queryByRole("textbox")).toBeNull();
  });

  it("stops every write to a node when only its parent carries the mark", async () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(<ValueField node={plc.LOCKED.speed} formatter={decimal} parser={smallParser} presets={[new Preset("max", 100)]} />);

    expect(plc.LOCKED.speed.meta.attributes.hmiReadOnly).toBeUndefined();

    act(() => {
      gateway.startSession();
      gateway.deliver("LOCKED.speed", 3);
    });
    expect(view.getByRole("img", { name: "State: Live" })).toBeTruthy();
    expect(view.getByText(ReadOnlyMarks.valueNote, { selector: "[data-part='read-only-note']" })).toBeTruthy();

    const max = view.getByRole("button", { name: /^Write max/ });

    expect(max.getAttribute("aria-disabled")).toBe("true");
    expect(max.hasAttribute("title")).toBe(false);
    expect(descriptionOf(max)).toBe(ReadOnlyMarks.valueNote);

    await act(async () => {
      fireEvent.click(max);
      await Promise.resolve();
    });
    expect(gateway.writes).toEqual([]);
  });
});
