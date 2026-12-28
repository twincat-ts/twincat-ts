import { describe, expect, it, vi } from "vitest";

import { RowState } from "./row-state.ts";
import { RowTally, TallyReport } from "./row-tally.ts";

describe("TallyReport", () => {
  it("counts each state, Live first, and names the worst", () => {
    const report = new TallyReport([RowState.live, RowState.live, RowState.stale]);

    expect(report.counts).toEqual([
      { state: RowState.live, count: 2 },
      { state: RowState.stale, count: 1 },
      { state: RowState.waiting, count: 0 },
      { state: RowState.unreadable, count: 0 },
      { state: RowState.mismatch, count: 0 },
    ]);
    expect(report.worst).toBe(RowState.stale);
  });

  it("has no worst state without rows", () => {
    expect(TallyReport.empty.worst).toBeUndefined();
    expect(TallyReport.empty.count(RowState.live)).toBe(0);
  });
});

describe("RowTally", () => {
  it("follows each row's latest state", () => {
    const tally = new RowTally();

    tally.set("a", RowState.waiting);
    tally.set("b", RowState.waiting);
    tally.set("a", RowState.live);

    expect(tally.report.count(RowState.live)).toBe(1);
    expect(tally.report.count(RowState.waiting)).toBe(1);
    expect(tally.report.worst).toBe(RowState.waiting);
  });

  it("drops a row on delete", () => {
    const tally = new RowTally();
    tally.set("a", RowState.mismatch);
    tally.set("b", RowState.live);

    tally.delete("a");

    expect(tally.report.states).toEqual([RowState.live]);
  });

  it("publishes a new report only when a row changes", () => {
    const tally = new RowTally();
    const onChange = vi.fn();
    const unsubscribe = tally.subscribe(onChange);

    tally.set("a", RowState.live);
    tally.set("a", RowState.live);
    tally.delete("missing");
    tally.delete("a");

    expect(onChange).toHaveBeenCalledTimes(2);
    expect(tally.readReport()).toBe(tally.report);
    unsubscribe();
  });
});
