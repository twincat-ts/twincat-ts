// @vitest-environment jsdom
import { PlcConnection } from "@twincat-ts/react";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";

import { useWriteOff } from "../hooks/use-write-off.ts";
import { EnumRowModel } from "../rules/enums/enum-row-model.ts";
import { Preset } from "../rules/shared/preset.ts";
import { SLOW_AFTER_MS } from "../rules/shared/write-model.ts";
import { WriteStatus } from "../rules/shared/write-status.ts";
import { E_Color, E_Mode, fakeTypes } from "../rules/testing/fake-types.ts";
import type { FieldSelectProps } from "./control-props.ts";
import { EnumField } from "./enum-field.tsx";
import { FieldComponentsProvider } from "./field-components.tsx";
import { connectFakePlc, holdWrites } from "./testing/fake-plc.ts";
import { decimal, smallParser } from "./testing/values.ts";
import { ValueField } from "./value-field.tsx";

/** An app's button with no adapter: it spreads what it gets onto a native `<button>`. */
function SpreadButton(props: ComponentProps<"button">) {
  return <button data-supplied="button" {...props} />;
}

/** An app's input with no adapter: it spreads what it gets onto a native `<input>`. */
function SpreadInput(props: ComponentProps<"input">) {
  return <input data-supplied="input" {...props} />;
}

/** An app's dropdown behind the adapter contract, drawn as a list of buttons. */
function AdaptedSelect({ value, onValueChange, options, placeholder, offReason, ...attributes }: FieldSelectProps) {
  return (
    <div {...attributes} role="listbox" data-supplied="select" data-off={offReason}>
      <span>{value === "" ? placeholder : value}</span>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => {
            onValueChange(option.value);
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

describe("fields with supplied components", () => {
  let errors: MockInstance<typeof console.error>;

  beforeEach(() => {
    errors = vi.spyOn(console, "error");
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    PlcConnection.current?.close();
    expect(errors.mock.calls).toEqual([]);
    errors.mockRestore();
  });

  it("keeps an unwrapped button focusable and stating why while off, ignoring clicks, with no React warning", async () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(
      <FieldComponentsProvider Button={SpreadButton}>
        <ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} presets={[new Preset("max", 100)]} />
      </FieldComponentsProvider>,
    );
    const finishWrite = holdWrites(gateway);
    vi.useFakeTimers();

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 3);
    });

    const button = view.getByRole("button", { name: /^Write max/ }) as HTMLButtonElement;

    expect(button.hasAttribute("aria-disabled")).toBe(false);
    expect(button.hasAttribute("title")).toBe(false);
    expect(button.hasAttribute("aria-describedby")).toBe(false);

    fireEvent.click(button);
    expect(gateway.writes).toEqual([100]);

    expect(button.hasAttribute("aria-disabled")).toBe(false);

    act(() => {
      vi.advanceTimersByTime(SLOW_AFTER_MS);
    });

    // A slow write is off with the gateway ready, so only the field stops this click.
    const reason = renderHook(() => useWriteOff(undefined, WriteStatus.slow(0))).result.current.reason;

    expect(button.getAttribute("data-supplied")).toBe("button");
    expect(button.getAttribute("data-intent")).toBe("preset");
    expect(button.disabled).toBe(false);

    button.focus();
    expect(document.activeElement).toBe(button);

    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.title).toBe(reason);

    const description = document.getElementById(button.getAttribute("aria-describedby") ?? "");

    expect(description?.hidden).toBe(true);
    expect(description?.textContent).toBe(reason);

    fireEvent.click(button);
    expect(gateway.writes).toEqual([100]);

    await act(async () => {
      finishWrite();
      await Promise.resolve();
    });
    expect(button.hasAttribute("aria-disabled")).toBe(false);
  });

  it("keeps an unwrapped input focusable and read-only while off, with no React warning", () => {
    const { plc } = connectFakePlc();
    const view = render(
      <FieldComponentsProvider Input={SpreadInput}>
        <ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} />
      </FieldComponentsProvider>,
    );
    const input = (view.getByRole("textbox") as HTMLInputElement);

    expect(input.getAttribute("data-supplied")).toBe("input");
    expect(input.disabled).toBe(false);
    expect(input.readOnly).toBe(true);
    expect(input.title).not.toBe("");

    input.focus();
    expect(document.activeElement).toBe(input);
  });

  it("draws every control of a value field with the supplied set", () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(
      <FieldComponentsProvider Input={SpreadInput} Button={SpreadButton} Select={AdaptedSelect}>
        <ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} presets={[new Preset("max", 100)]} />
      </FieldComponentsProvider>,
    );

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 3);
    });

    const intents = view.getAllByRole("button").map((button) => button.getAttribute("data-intent"));

    expect(intents).toEqual(["preset", "write"]);
    expect(view.container.querySelectorAll("button:not([data-supplied])")).toHaveLength(0);
    expect(view.container.querySelectorAll("input:not([data-supplied])")).toHaveLength(0);
  });

  it("draws an enum's dropdown with the supplied Select, which fills Raw and is told why it is off", () => {
    const { plc, gateway } = connectFakePlc();
    const model = new EnumRowModel(plc.MAIN.mode, E_Mode, fakeTypes);
    const view = render(
      <FieldComponentsProvider Input={SpreadInput} Button={SpreadButton} Select={AdaptedSelect}>
        <EnumField model={model} />
      </FieldComponentsProvider>,
    );
    const select = view.getByRole("listbox", { name: "Member to enter in the Raw input of MAIN.mode" });

    expect(select.getAttribute("data-off")).not.toBeNull();
    expect(view.getByText("Choose a member")).toBeTruthy();

    fireEvent.click(view.getByRole("button", { name: "Service (255)" }));
    expect((view.getByRole("textbox") as HTMLInputElement).value).toBe("");

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.mode", 0);
    });
    expect(select.hasAttribute("data-off")).toBe(false);

    fireEvent.click(view.getByRole("button", { name: "Service (255)" }));
    expect((view.getByRole("textbox") as HTMLInputElement).value).toBe("255");
    expect(view.getByText("Service")).toBeTruthy();
  });

  it("draws an enum's segments with the supplied Button, carrying their pressed state", () => {
    const { plc, gateway } = connectFakePlc();
    const model = new EnumRowModel(plc.MAIN.color, E_Color, fakeTypes);
    const view = render(
      <FieldComponentsProvider Button={SpreadButton}>
        <EnumField model={model} />
      </FieldComponentsProvider>,
    );

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.color", 1);
    });

    const green = view.getByRole("button", { name: "Write Green (1) to MAIN.color" });

    expect(green.getAttribute("data-supplied")).toBe("button");
    expect(green.getAttribute("data-intent")).toBe("preset");
    expect(green.getAttribute("aria-pressed")).toBe("true");
  });

  it("draws a component the provider leaves out as plain HTML", () => {
    const { plc } = connectFakePlc();
    const view = render(
      <FieldComponentsProvider Button={SpreadButton}>
        <ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} />
      </FieldComponentsProvider>,
    );

    expect(view.getByRole("button").getAttribute("data-supplied")).toBe("button");
    expect(view.getByRole("textbox").hasAttribute("data-supplied")).toBe(false);
  });

  it("lets the nearest provider win, with no merging", () => {
    const { plc } = connectFakePlc();
    const view = render(
      <FieldComponentsProvider Input={SpreadInput} Button={SpreadButton}>
        <FieldComponentsProvider Button={SpreadButton}>
          <ValueField node={plc.MAIN.speed} formatter={decimal} parser={smallParser} />
        </FieldComponentsProvider>
      </FieldComponentsProvider>,
    );

    expect(view.getByRole("button").getAttribute("data-supplied")).toBe("button");
    expect(view.getByRole("textbox").hasAttribute("data-supplied")).toBe(false);
  });
});
