// @vitest-environment jsdom
import { connect, createRoot as createTree, PlcConnection } from "@twincat-ts/react";
import { FieldComponentsProvider, type LiveNode } from "@twincat-ts/react-ui";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FieldButton, FieldInput, FieldSelect } from "@/components/field-components";

import { descriptor } from "../generated/plc/descriptor.ts";
import type { PlcTree } from "../generated/plc/tree.ts";
import { HandGateway } from "../shared/hand-gateway.ts";
import { clickNamed, enterText, MountedRows } from "../shared/mounted-rows.tsx";
import { EntryRows } from "./entry-rows.tsx";
import { NumberBase } from "./number-base.ts";
import { entryOf } from "./rows/entry-of.ts";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const rows = new MountedRows();

afterEach(() => {
  rows.unmountAll();
  document.body.replaceChildren();
  PlcConnection.current?.close();
});

/** The row of the node `pick` chooses, live over a gateway the test plays by hand. */
function mountEntry(pick: (plc: PlcTree) => LiveNode<unknown>) {
  const plc = createTree<PlcTree>(descriptor);
  const gateway = new HandGateway();
  const write = vi.spyOn(gateway, "write");
  connect(plc, { transport: gateway });
  const { path } = pick(plc);

  const host = rows.mount(
    <FieldComponentsProvider Input={FieldInput} Button={FieldButton} Select={FieldSelect}>
      <table>
        <tbody>
          <EntryRows entry={entryOf(pick(plc))} place={{ label: path, depth: 0 }} base={NumberBase.decimal} />
        </tbody>
      </table>
    </FieldComponentsProvider>,
  );
  document.body.append(host);
  act(() => {
    gateway.startSession();
  });

  const deliver = (value: unknown, below = "") => {
    act(() => {
      gateway.emit({ op: "values", updates: [{ path: `${path}${below}`, seq: 1, value }] });
    });
  };

  const input = (name: string) => {
    const found = host.querySelector<HTMLInputElement>(`input[aria-label^='New value for ${path}${name}']`);
    if (found === null) {
      throw new Error(`No box for ${name}.`);
    }

    return found;
  };

  const names = () => [...host.querySelectorAll("th[scope=row]")].map((cell) => cell.textContent);
  return { host, path, write, deliver, input, names };
}

/** Presses `key` in `input`. */
function press(input: HTMLInputElement, key: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  act(() => {
    input.dispatchEvent(event);
  });
  return event;
}

/** Lets a write's promise settle. */
async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

const componentB = { bActive: true, stSub: { TestBOOL: false, TestREAL: 1.5 }, fActualSpeed: 3 };

/** `TestComponentB` with a live value for the struct and its members. */
function mountStruct() {
  const mounted = mountEntry((plc) => plc.TestGlobals.TestComponentB);
  mounted.deliver(componentB);
  clickNamed(mounted.host, `${mounted.path}, 3 members`);
  mounted.deliver(true, ".bActive");
  mounted.deliver(3, ".fActualSpeed");
  return mounted;
}

describe("EntryRows of a struct", () => {
  it("opens into its members and closes again", () => {
    const { host, path, names } = mountStruct();
    expect(names()).toEqual([path, "bActive", "stSub", "fActualSpeed"]);

    clickNamed(host, `${path}, 3 members`);
    expect(names()).toEqual([path]);
  });

  it("sends the changed members together over the PLC's latest values", async () => {
    const { host, path, write, deliver, input } = mountStruct();
    clickNamed(host, `Edit ${path}`);
    enterText(input(".fActualSpeed"), "2.5");
    clickNamed(host, `Toggle ${path}.bActive`);
    expect(host.querySelector("[data-part=staged] code")?.textContent).toBe("FALSE");
    expect(write).not.toHaveBeenCalled();

    deliver({ ...componentB, stSub: { TestBOOL: true, TestREAL: 9 } });
    clickNamed(host, `Write 2 changed to ${path}`);
    await settle();

    expect(write).toHaveBeenCalledExactlyOnceWith(path, { bActive: false, stSub: { TestBOOL: true, TestREAL: 9 }, fActualSpeed: 2.5 });
    expect(host.querySelector(`button[aria-label='Edit ${path}']`)).not.toBeNull();
  });

  it("offers one draft, for the struct it started on, and drops it on Cancel", () => {
    const { host, path, write } = mountStruct();
    expect(host.querySelectorAll("button[aria-label^='Edit ']")).toHaveLength(2);

    clickNamed(host, `Edit ${path}`);
    expect(host.querySelectorAll("button[aria-label^='Edit ']")).toHaveLength(0);
    expect(host.querySelectorAll("button[aria-label^='Write 0 changed']")).toHaveLength(1);

    clickNamed(host, `Toggle ${path}.bActive`);
    clickNamed(host, "Cancel");
    clickNamed(host, `Edit ${path}`);
    expect(host.textContent).toContain("0 changed");
    expect(write).not.toHaveBeenCalled();
  });

  it("keeps a nested struct open and takes its members into the draft", async () => {
    const { host, path, write, deliver, input } = mountStruct();
    clickNamed(host, `${path}.stSub, 2 members`);
    deliver(1.5, ".stSub.TestREAL");

    clickNamed(host, `Edit ${path}`);
    enterText(input(".stSub.TestREAL"), "4");
    clickNamed(host, `Write 1 changed to ${path}`);
    await settle();

    expect(write).toHaveBeenCalledExactlyOnceWith(path, { ...componentB, stSub: { TestBOOL: false, TestREAL: 4 } });
  });

  it("keeps the draft when the PLC refuses it", async () => {
    const { host, path, write } = mountStruct();
    write.mockRejectedValueOnce(new Error("ADS 1808"));
    clickNamed(host, `Edit ${path}`);
    clickNamed(host, `Toggle ${path}.bActive`);
    clickNamed(host, `Write 1 changed to ${path}`);
    await settle();

    expect(host.textContent).toContain("Failed: ADS 1808");
    expect(host.textContent).toContain("1 changed");
  });

  it("goes back to the live value on a second Toggle", () => {
    const { host, path } = mountStruct();
    clickNamed(host, `Edit ${path}`);

    clickNamed(host, `Toggle ${path}.bActive`);
    expect(host.textContent).toContain("1 changed");

    clickNamed(host, `Toggle ${path}.bActive`);
    expect(host.textContent).toContain("0 changed");
  });

  it("states the PLC's read-only mark once, on the row that carries it", () => {
    const { host, path } = mountEntry((plc) => plc.TestGlobals.TestUnion);
    clickNamed(host, path);

    expect(host.textContent.match(/Read-only/g)).toHaveLength(1);
    expect(host.querySelectorAll("input")).toHaveLength(0);
  });
});

/** `TestArrayDINT`, live and open. */
function mountArray() {
  const mounted = mountEntry((plc) => plc.TestGlobals.TestComponentD.TestArrayDINT);
  mounted.deliver([10, 11, 12, 13, 14, 15, 16]);
  clickNamed(mounted.host, `${mounted.path}, 7 elements`);
  return mounted;
}

describe("EntryRows of an array", () => {
  it("shows each element under its index", () => {
    const { host } = mountArray();

    expect([...host.querySelectorAll("[data-part=array-grid] th")].map((cell) => cell.textContent)).toEqual(["0", "1", "2", "3", "4", "5", "6"]);
    expect([...host.querySelectorAll("[data-part=array-grid] button")].map((cell) => cell.textContent)).toEqual(["10", "11", "12", "13", "14", "15", "16"]);
  });

  it("writes the one element typed on Enter", async () => {
    const { host, path, write, input } = mountArray();
    clickNamed(host, `Edit ${path}[2]`);
    enterText(input("[2]"), "42");
    const enter = press(input("[2]"), "Enter");
    await settle();

    // Focus is back on the cell, which the same key would open again.
    expect(enter.defaultPrevented).toBe(true);

    expect(write).toHaveBeenCalledExactlyOnceWith(`${path}[2]`, 42);
    expect(host.querySelector("[data-part=array-grid] input")).toBeNull();
  });

  it("writes nothing on Escape", () => {
    const { host, path, write, input } = mountArray();
    clickNamed(host, `Edit ${path}[2]`);
    enterText(input("[2]"), "42");
    press(input("[2]"), "Escape");

    expect(host.querySelector("[data-part=array-grid] input")).toBeNull();
    expect(write).not.toHaveBeenCalled();
  });

  it("keeps the box open and says why when the entry can't be written", () => {
    const { host, path, write, input } = mountArray();
    clickNamed(host, `Edit ${path}[2]`);
    enterText(input("[2]"), "many");
    expect(host.textContent).not.toContain("Enter a decimal");

    press(input("[2]"), "Enter");
    expect(host.textContent).toContain("[2]: Enter a decimal integer or 16# hex.");
    expect(input("[2]").getAttribute("aria-invalid")).toBe("true");
    expect(write).not.toHaveBeenCalled();
  });

  it("collects changes and writes the array once", async () => {
    const { host, path, write, input } = mountArray();
    clickNamed(host, `Edit ${path}`);
    for (const [label, text] of [["[0]", "1"], ["[6]", "7"]] as const) {
      clickNamed(host, `Edit ${path}${label}`);
      enterText(input(label), text);
      press(input(label), "Enter");
    }

    expect(write).not.toHaveBeenCalled();
    clickNamed(host, `Write 2 changed to ${path}`);
    await settle();

    expect(write).toHaveBeenCalledExactlyOnceWith(path, [1, 11, 12, 13, 14, 15, 7]);
  });

  it("flips a bit on a click", async () => {
    const { host, path, write, deliver } = mountEntry((plc) => plc.TestGlobals.TestArrays.Bools);
    deliver(Array.from({ length: 10 }, () => false));
    clickNamed(host, `${path}, 10 elements`);
    clickNamed(host, `Toggle ${path}[3]`);
    await settle();

    expect(write).toHaveBeenCalledExactlyOnceWith(`${path}[3]`, true);
  });
});
