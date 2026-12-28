// @vitest-environment jsdom
import { type LeafNode, PlcConnection } from "@twincat-ts/react";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useLiveValue } from "../hooks/use-live-value.ts";
import { useWrite } from "../hooks/use-write.ts";
import { EnumRowModel } from "../rules/enums/enum-row-model.ts";
import { Preset } from "../rules/shared/preset.ts";
import { ReadOnlyMarks } from "../rules/shared/read-only-marks.ts";
import { E_Color, fakeTypes } from "../rules/testing/fake-types.ts";
import { EnumWriteControl } from "./enum-write-control.tsx";
import { connectFakePlc } from "./testing/fake-plc.ts";
import { decimal, smallParser } from "./testing/values.ts";
import { valueNoteOf } from "./value-note.ts";
import { WriteControl } from "./write-control.tsx";

/** A row an app draws itself around `WriteControl`, with the input holding `7` and the read-only answer for `node`. */
function OwnValueRow({ node }: { readonly node: LeafNode<number> }) {
  const reading = useLiveValue(node);
  const handle = useWrite(node);

  return (
    <WriteControl
      path={node.path}
      formatter={decimal}
      parser={smallParser}
      presets={[new Preset("max", 100)]}
      disabledReason={reading.disabledReason}
      readOnlyNote={valueNoteOf(node)}
      handle={handle}
      text="7"
      onTextChange={() => undefined}
    />
  );
}

/** A row an app draws itself around `EnumWriteControl`, with the read-only answer for the model's node. */
function OwnEnumRow({ model }: { readonly model: EnumRowModel }) {
  const reading = useLiveValue(model.node);
  const handle = useWrite(model.node);

  return (
    <EnumWriteControl
      model={model}
      shown={reading.shown}
      disabledReason={reading.disabledReason}
      readOnlyNote={valueNoteOf(model.node)}
      handle={handle}
    />
  );
}

/** Clicks every button in `container`, then submits every form, as Enter in its input does. */
async function pressEverything(container: HTMLElement): Promise<void> {
  await act(async () => {
    for (const button of container.querySelectorAll("button")) {
      fireEvent.click(button);
    }

    for (const form of container.querySelectorAll("form")) {
      fireEvent.submit(form);
    }

    await Promise.resolve();
  });
}

describe("write controls with the read-only answer passed", () => {
  afterEach(() => {
    cleanup();
    PlcConnection.current?.close();
  });

  it("writes a preset and an entry to a node no mark covers", async () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(<OwnValueRow node={plc.MAIN.speed} />);

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.speed", 3);
    });
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: /^Write max/ }));
      await Promise.resolve();
    });
    expect(gateway.writes).toEqual([100]);

    await act(async () => {
      fireEvent.submit(view.getByRole("textbox").closest("form") as HTMLFormElement);
      await Promise.resolve();
    });
    expect(gateway.writes).toEqual([100, 7]);
  });

  it("sends no write from WriteControl to a node under a mark, on a click or Enter", async () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(<OwnValueRow node={plc.LOCKED.speed} />);

    act(() => {
      gateway.startSession();
      gateway.deliver("LOCKED.speed", 3);
    });
    expect(view.getByText(ReadOnlyMarks.valueNote, { selector: "[data-part='read-only-note']" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Write 7 to LOCKED.speed" }).getAttribute("aria-disabled")).toBe("true");

    await pressEverything(view.container);
    expect(gateway.writes).toEqual([]);
  });

  it("sends no write from EnumWriteControl to a node under a mark, on a click or Enter", async () => {
    const { plc, gateway } = connectFakePlc();
    const model = new EnumRowModel(plc.LOCKED.color, E_Color, fakeTypes);
    const view = render(<OwnEnumRow model={model} />);

    act(() => {
      gateway.startSession();
      gateway.deliver("LOCKED.color", 1);
    });
    expect(view.getByText(ReadOnlyMarks.valueNote, { selector: "[data-part='read-only-note']" })).toBeTruthy();
    expect(view.getByRole("button", { name: "Write Blue (10) to LOCKED.color" }).getAttribute("aria-disabled")).toBe("true");

    await pressEverything(view.container);
    expect(gateway.writes).toEqual([]);
  });

  it("refuses at the type level a caller that leaves the read-only answer out", () => {
    const { plc } = connectFakePlc();
    const speed = renderHook(() => useWrite(plc.MAIN.speed)).result.current;
    const color = renderHook(() => useWrite(plc.MAIN.color)).result.current;
    const model = new EnumRowModel(plc.MAIN.color, E_Color, fakeTypes);
    const valueProps = { path: "MAIN.speed", formatter: decimal, parser: smallParser, disabledReason: undefined, handle: speed };
    const enumProps = { model, shown: undefined, disabledReason: undefined, handle: color };

    // @ts-expect-error: `readOnlyNote` is required, even though `undefined` is a valid answer.
    const value = <WriteControl {...valueProps} />;
    // @ts-expect-error: `readOnlyNote` is required, even though `undefined` is a valid answer.
    const enumControl = <EnumWriteControl {...enumProps} />;

    expect(value.props).not.toHaveProperty("readOnlyNote");
    expect(enumControl.props).not.toHaveProperty("readOnlyNote");
  });
});
