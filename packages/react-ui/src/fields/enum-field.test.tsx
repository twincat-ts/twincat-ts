// @vitest-environment jsdom
import { PlcConnection } from "@twincat-ts/react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { EnumRowModel } from "../rules/enums/enum-row-model.ts";
import { ReadOnlyMarks } from "../rules/shared/read-only-marks.ts";
import { E_Color, E_Mode, fakeTypes } from "../rules/testing/fake-types.ts";
import { EnumField } from "./enum-field.tsx";
import { connectFakePlc } from "./testing/fake-plc.ts";

describe("EnumField on plain HTML", () => {
  afterEach(() => {
    cleanup();
    PlcConnection.current?.close();
  });

  it("draws fewer than four members as segments, pressed for the PLC's member, each writing at once", async () => {
    const { plc, gateway } = connectFakePlc();
    const model = new EnumRowModel(plc.MAIN.color, E_Color, fakeTypes);
    const view = render(<EnumField model={model} />);
    const green = () => view.getByRole("button", { name: "Write Green (1) to MAIN.color" });

    expect(view.queryByRole("combobox")).toBeNull();
    expect(green().hasAttribute("aria-pressed")).toBe(false);

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.color", 1);
    });
    expect(green().getAttribute("aria-pressed")).toBe("true");
    expect(view.getByRole("button", { name: "Write Red (0) to MAIN.color" }).getAttribute("aria-pressed")).toBe("false");
    expect(view.getByText("Green (1)")).toBeTruthy();

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Write Blue (10) to MAIN.color" }));
      await Promise.resolve();
    });
    expect(gateway.writes).toEqual([10]);
  });

  it("draws four or more members as a dropdown that fills Raw, whose Write sends the member", async () => {
    const { plc, gateway } = connectFakePlc();
    const model = new EnumRowModel(plc.MAIN.mode, E_Mode, fakeTypes);
    const view = render(<EnumField model={model} />);

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.mode", 0);
    });

    const dropdown = (view.getByRole("combobox", { name: "Member to enter in the Raw input of MAIN.mode" }) as HTMLSelectElement);
    const raw = (view.getByRole("textbox", { name: "New value for MAIN.mode" }) as HTMLInputElement);

    expect(dropdown.value).toBe("");
    expect(dropdown.options[0]?.text).toBe("Choose a member");

    fireEvent.change(dropdown, { target: { value: "Service" } });
    expect(raw.value).toBe("255");

    fireEvent.change(raw, { target: { value: "99" } });
    expect(dropdown.value).toBe("");

    fireEvent.change(raw, { target: { value: "2" } });
    expect(dropdown.value).toBe("Auto");

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Write Auto (2) to MAIN.mode" }));
      await Promise.resolve();
    });
    expect(gateway.writes).toEqual([2]);
  });

  it("natively disables the dropdown while off, stating why", () => {
    const { plc } = connectFakePlc();
    const model = new EnumRowModel(plc.MAIN.mode, E_Mode, fakeTypes);
    const view = render(<EnumField model={model} />);
    const dropdown = (view.getByRole("combobox") as HTMLSelectElement);
    const reasonId = dropdown.getAttribute("aria-describedby") ?? "";

    expect(dropdown.disabled).toBe(true);
    expect(dropdown.title).not.toBe("");
    expect(document.getElementById(reasonId)?.textContent).toBe(dropdown.title);
  });

  it("stops member writes when only the parent carries the mark", async () => {
    const { plc, gateway } = connectFakePlc();
    const model = new EnumRowModel(plc.LOCKED.color, E_Color, fakeTypes);
    const view = render(<EnumField model={model} />);

    act(() => {
      gateway.startSession();
      gateway.deliver("LOCKED.color", 1);
    });

    const blue = view.getByRole("button", { name: "Write Blue (10) to LOCKED.color" });

    expect(view.getByText(ReadOnlyMarks.valueNote, { selector: "[data-part='read-only-note']" })).toBeTruthy();
    expect(blue.getAttribute("aria-disabled")).toBe("true");

    await act(async () => {
      fireEvent.click(blue);
      await Promise.resolve();
    });
    expect(gateway.writes).toEqual([]);
  });

  it("hides the controls while Mismatch", () => {
    const { plc, gateway } = connectFakePlc();
    const model = new EnumRowModel(plc.MAIN.color, E_Color, fakeTypes);
    const view = render(<EnumField model={model} />);

    act(() => {
      gateway.startSession();
      gateway.emit({ op: "status", plc: "run", mismatched: ["MAIN.color"] });
    });

    expect(view.queryByRole("button")).toBeNull();
    expect(view.queryByRole("textbox")).toBeNull();
  });
});
