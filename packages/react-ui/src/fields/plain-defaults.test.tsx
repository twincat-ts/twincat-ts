// @vitest-environment jsdom
import { carriesAttribute, ConnectionState, PlcConnection } from "@twincat-ts/react";
import { act, cleanup, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ArrayCase } from "../rules/arrays/array-case.ts";
import { IntegerCells } from "../rules/arrays/cells/integer-cells.ts";
import { ReadOnlyMarks } from "../rules/shared/read-only-marks.ts";
import { noValueText } from "../rules/shared/row-state.ts";
import { StructTree } from "../rules/structures/struct-tree.ts";
import { fakeTypes } from "../rules/testing/fake-types.ts";
import { PlainArrayGrid } from "./plain-array-grid.tsx";
import { PlainStructTree } from "./plain-struct-tree.tsx";
import { connectFakePlc } from "./testing/fake-plc.ts";

const marks = new ReadOnlyMarks(carriesAttribute);

describe("PlainArrayGrid", () => {
  afterEach(() => {
    cleanup();
    PlcConnection.current?.close();
  });

  it("shows no cells before a value, then the elements on the PLC's own indices, and draws no control", () => {
    const { plc, gateway } = connectFakePlc();
    const arrayCase = ArrayCase.flat(plc.MAIN.cells, IntegerCells.int, marks);
    const view = render(<PlainArrayGrid arrayCase={arrayCase} className="grid" />);

    expect(view.getByText(noValueText)).toBeTruthy();
    expect(view.queryByRole("table")).toBeNull();

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.cells", [4, 5]);
    });

    const table = view.getByRole("table");

    expect(within(table).getByRole("columnheader", { name: "-1" })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: "0" })).toBeTruthy();
    expect(within(table).getByText("4")).toBeTruthy();
    expect(within(table).getByText("5")).toBeTruthy();
    expect(view.getByRole("img", { name: "State: Live" })).toBeTruthy();
    expect(view.container.firstElementChild?.className).toBe("grid");
    expect(view.queryByRole("button")).toBeNull();
    expect(view.queryByRole("textbox")).toBeNull();
  });

  it("marks a Stale grid", () => {
    const { plc, gateway } = connectFakePlc();
    const arrayCase = ArrayCase.flat(plc.MAIN.cells, IntegerCells.int, marks);
    const view = render(<PlainArrayGrid arrayCase={arrayCase} />);

    act(() => {
      gateway.startSession();
      gateway.deliver("MAIN.cells", [4, 5]);
      gateway.moveTo(ConnectionState.disconnected);
    });

    expect(view.container.firstElementChild?.getAttribute("data-stale")).toBe("true");
    expect(view.getByText("4")).toBeTruthy();
  });

  it("states the mark when only the parent carries it", () => {
    const { plc } = connectFakePlc();
    const arrayCase = ArrayCase.flat(plc.LOCKED.cells, IntegerCells.int, marks);
    const view = render(<PlainArrayGrid arrayCase={arrayCase} />);

    expect(plc.LOCKED.cells.meta.attributes.hmiReadOnly).toBeUndefined();
    expect(view.getByText(ReadOnlyMarks.arrayNote)).toBeTruthy();
  });

  it("gives an open array no note", () => {
    const { plc } = connectFakePlc();
    const arrayCase = ArrayCase.flat(plc.MAIN.cells, IntegerCells.int, marks);
    const view = render(<PlainArrayGrid arrayCase={arrayCase} />);

    expect(view.queryByText(ReadOnlyMarks.arrayNote)).toBeNull();
  });
});

describe("PlainStructTree", () => {
  afterEach(() => {
    cleanup();
    PlcConnection.current?.close();
  });

  it("draws one line per leaf with its value and state, and no control", () => {
    const { plc, gateway } = connectFakePlc();
    const view = render(<PlainStructTree tree={new StructTree(plc.MIXED, fakeTypes, marks)} className="tree" />);

    expect(view.getAllByText(noValueText)).toHaveLength(2);

    act(() => {
      gateway.startSession();
      gateway.deliver("MIXED.open", 1.5);
    });

    const line = view.getByText("open").parentElement as HTMLElement;

    expect(within(line).getByText("1.5")).toBeTruthy();
    expect(within(line).getByRole("img", { name: "State: Live" })).toBeTruthy();
    expect(view.container.firstElementChild?.className).toBe("tree");
    expect(view.queryByRole("button")).toBeNull();
  });

  it("labels a marked member and says what the PLC marks", () => {
    const { plc } = connectFakePlc();
    const view = render(<PlainStructTree tree={new StructTree(plc.MIXED, fakeTypes, marks)} />);
    const shut = view.getByText("shut").parentElement as HTMLElement;
    const open = view.getByText("open").parentElement as HTMLElement;

    expect(view.getByText(ReadOnlyMarks.membersNote)).toBeTruthy();
    expect(within(shut).getByText(ReadOnlyMarks.leafLabel)).toBeTruthy();
    expect(within(open).queryByText(ReadOnlyMarks.leafLabel)).toBeNull();
  });

  it("states the mark when only the parent carries it", () => {
    const { plc } = connectFakePlc();
    const view = render(<PlainStructTree tree={new StructTree(plc.LOCKED.cells, fakeTypes, marks)} />);

    expect(plc.LOCKED.cells.meta.attributes.hmiReadOnly).toBeUndefined();
    expect(view.getByText(ReadOnlyMarks.symbolNote)).toBeTruthy();
  });

  it("draws an array branch as a native branch, open while it holds few leaves", () => {
    const { plc } = connectFakePlc();
    const view = render(<PlainStructTree tree={new StructTree(plc.MAIN, fakeTypes, marks)} />);
    const branch = view.getByText("cells").closest("details");

    expect(branch?.open).toBe(true);
    expect(branch?.querySelectorAll("[data-part='tree-leaf']")).toHaveLength(2);
  });
});
