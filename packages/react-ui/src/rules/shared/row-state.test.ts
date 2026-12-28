import { describe, expect, it } from "vitest";

import { RowState, rowStateMarks, rowStatesCounted, rowStatesWorstFirst, worstRowState } from "./row-state.ts";
import { TallyReport } from "./row-tally.ts";

describe("RowState", () => {
  it("gives every state a glyph and a word", () => {
    const marks = Object.values(RowState).map((state) => rowStateMarks[state]);

    expect(marks).toEqual([
      { glyph: "◌", word: "Waiting" },
      { glyph: "●", word: "Live" },
      { glyph: "◐", word: "Stale" },
      { glyph: "⊘", word: "Mismatch" },
      { glyph: "△", word: "Unreadable" },
    ]);
  });

  it("ranks Mismatch, Unreadable, Stale, Waiting, Live from worst to best", () => {
    expect(rowStatesWorstFirst).toEqual(["mismatch", "unreadable", "stale", "waiting", "live"]);
  });

  it("counts every state once, Live first", () => {
    expect(rowStatesCounted).toEqual(["live", "stale", "waiting", "unreadable", "mismatch"]);
  });

  it("picks the worst state present", () => {
    expect(worstRowState([RowState.live, RowState.waiting, RowState.live])).toBe(RowState.waiting);
    expect(worstRowState([RowState.waiting, RowState.stale])).toBe(RowState.stale);
    expect(worstRowState([RowState.stale, RowState.mismatch, RowState.live])).toBe(RowState.mismatch);
    expect(worstRowState([RowState.live])).toBe(RowState.live);
    expect(worstRowState([RowState.stale, RowState.unreadable])).toBe(RowState.unreadable);
    expect(worstRowState([RowState.unreadable, RowState.mismatch])).toBe(RowState.mismatch);
  });

  it("has a section header count an Unreadable row and show it as the worst", () => {
    const report = new TallyReport([RowState.live, RowState.stale, RowState.unreadable]);

    expect(report.counts).toEqual([
      { state: RowState.live, count: 1 },
      { state: RowState.stale, count: 1 },
      { state: RowState.waiting, count: 0 },
      { state: RowState.unreadable, count: 1 },
      { state: RowState.mismatch, count: 0 },
    ]);
    expect(report.worst).toBe(RowState.unreadable);
  });

  it("has no worst state without rows", () => {
    expect(worstRowState([])).toBeUndefined();
  });
});
