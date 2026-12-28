// @vitest-environment jsdom
import type { Attributes } from "@twincat-ts/protocol";
import { connect, ConnectionState, createRoot as createTree, type LeafNode, PlcConnection } from "@twincat-ts/react";
import { accept, FieldComponentsProvider, mismatchText, Preset, type ValueFormatter, type ValueParser } from "@twincat-ts/react-ui";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FieldButton, FieldInput, FieldSelect } from "@/components/field-components";

import { HandGateway } from "../shared/hand-gateway.ts";
import { clickNamed, enterText, MountedRows } from "../shared/mounted-rows.tsx";
import { LiveRow } from "./live-row.tsx";
import { NumberBase } from "./number-base.ts";
import { HexFormatter } from "./rows/hex-formatter.ts";
import type { LiveRowModel } from "./rows/row-model.ts";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const formatter: ValueFormatter<number> = { text: (value) => String(value), bytes: (value) => `16#${value.toString(16)}` };
const parser: ValueParser<number> = { parse: (entry) => accept(Number(entry)) };
const rows = new MountedRows();

afterEach(() => {
  rows.unmountAll();
  PlcConnection.current?.close();
});

/** A row over a real connection to a gateway the test plays by hand. */
function mountRow(options: { readonly attributes?: Attributes; readonly category?: string; readonly base?: NumberBase; readonly model?: Partial<LiveRowModel<number>> } = {}) {
  const attributes = options.attributes ?? {};
  const plc = createTree<{ readonly Speed: LeafNode<number> }>({
    members: [{ kind: "leaf", segment: "Speed", meta: { comment: undefined, attributes, type: { name: "INT", comment: undefined, attributes: {} } } }],
  });
  const gateway = new HandGateway();
  const write = vi.spyOn(gateway, "write");
  connect(plc, { transport: gateway });

  const model: LiveRowModel<number> = {
    node: plc.Speed,
    typeLabel: "INT",
    formatter,
    hex: new HexFormatter(formatter),
    parser,
    presets: [new Preset("Maximum", 99)],
    ...options.model,
  };
  const host = rows.mount(
    <FieldComponentsProvider Input={FieldInput} Button={FieldButton} Select={FieldSelect}>
      <table>
        <tbody>
          <LiveRow model={model} base={options.base ?? NumberBase.decimal} place={{ label: "Speed", depth: 0, category: options.category }} />
        </tbody>
      </table>
    </FieldComponentsProvider>,
  );

  const goLive = () => {
    act(() => {
      gateway.startSession();
      gateway.emit({ op: "values", updates: [{ path: "Speed", seq: 1, value: 7 }] });
    });
  };

  const input = () => host.querySelector<HTMLInputElement>("input[aria-label^='New value']");
  const state = () => host.querySelector("tr")?.getAttribute("data-state");
  return { gateway, write, host, goLive, input, state };
}

describe("LiveRow", () => {
  it("shows the datatype, the path and the live value", () => {
    const { host, goLive, state } = mountRow();
    goLive();

    expect(state()).toBe("live");
    expect(host.querySelector("td")?.textContent).toBe("INT");
    expect(host.querySelector("th[scope=row]")?.textContent).toBe("Speed");
    expect(host.querySelector("[data-part=value]")?.textContent).toBe("7");
  });

  it("shows no value before the first one arrives", () => {
    const { host, state } = mountRow();

    expect(state()).toBe("waiting");
    expect(host.querySelector("[data-part=value]")).toBeNull();
    expect(host.querySelector("[data-part=message]")?.textContent).toBe("No value yet");
  });

  it("marks the last value stale, with its time, when the gateway drops", () => {
    const { gateway, host, goLive, state } = mountRow();
    goLive();

    act(() => {
      gateway.moveTo(ConnectionState.disconnected);
    });

    expect(state()).toBe("stale");
    expect(host.querySelector("[data-part=value]")?.textContent).toMatch(/^7, stale, as of \d\d:\d\d:\d\d/);
  });

  it("sends the typed value and leaves the live value to the PLC", async () => {
    const { host, write, goLive, input } = mountRow();
    goLive();
    const box = input();
    if (box === null) {
      throw new Error("The row drew no input.");
    }

    enterText(box, "42");
    clickNamed(host, "Write");
    await act(async () => {
      await Promise.resolve();
    });

    expect(write).toHaveBeenCalledWith("Speed", 42);
    expect(host.querySelector("[data-part=value] code")?.textContent).toBe("7");
  });

  it("says why a symbol the PLC marks read-only has no control", () => {
    const { host, goLive, input } = mountRow({ attributes: { hmiReadOnly: true } });
    goLive();

    expect(input()).toBeNull();
    expect(host.querySelectorAll("button")).toHaveLength(0);
    expect(host.querySelector("td:last-child")?.textContent).toBe("Read-only: marked hmiReadOnly in the PLC");
  });

  it("puts the mismatch message where the value and the control were", () => {
    const { gateway, host, goLive, input } = mountRow();
    goLive();

    act(() => {
      gateway.emit({ op: "status", plc: "run", mismatched: ["Speed"] });
    });

    expect(host.querySelector("[data-part=message]")?.textContent).toBe(mismatchText);
    expect(input()).toBeNull();
  });

  it("shows the value in hex when the table does", () => {
    const { host, goLive } = mountRow({ base: NumberBase.hex });
    goLive();

    expect(host.querySelector("[data-part=value]")?.textContent).toBe("16#7");
  });

  it("writes the value picked from the box's menu", async () => {
    const { host, write, goLive } = mountRow();
    document.body.append(host);
    goLive();

    clickNamed(host, "Quick values for Speed");
    const item = await vi.waitUntil(() => document.querySelector<HTMLElement>("[role=menuitem]"));
    expect(item.getAttribute("aria-label")).toBe("Write Maximum (99) to Speed");
    expect(item.textContent).toBe("Maximum99");

    await act(async () => {
      item.click();
      await Promise.resolve();
    });

    expect(write).toHaveBeenCalledWith("Speed", 99);
    host.remove();
  });

  it("turns the menu off while the row takes no writes", () => {
    const { host } = mountRow();

    expect(host.querySelector<HTMLButtonElement>("button[aria-label^='Quick values']")?.disabled).toBe(true);
  });

  it("writes the opposite value from Toggle on a type with two values", async () => {
    const { host, write, goLive, input } = mountRow({ model: { toggled: (value) => -value } });
    goLive();

    clickNamed(host, "Toggle Speed");
    await act(async () => {
      await Promise.resolve();
    });

    expect(input()).toBeNull();
    expect(write).toHaveBeenCalledWith("Speed", -7);
  });

  it("spans its category to the end of the table body", () => {
    const { host } = mountRow({ category: "Integer" });
    const cell = host.querySelector("th[scope=rowgroup]");

    expect(cell?.textContent).toBe("Integer");
    expect(cell?.getAttribute("rowspan")).toBe("0");
  });
});
