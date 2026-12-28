// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { RowState } from "../rules/shared/row-state.ts";
import { RowTally } from "../rules/shared/row-tally.ts";
import { useTallyReport } from "./use-tally-report.ts";

describe("useTallyReport", () => {
  afterEach(() => {
    cleanup();
  });

  it("follows the tally through each new report", () => {
    const tally = new RowTally();
    const { result } = renderHook(() => useTallyReport(tally));
    expect(result.current.worst).toBeUndefined();

    act(() => {
      tally.set("a", RowState.live);
      tally.set("b", RowState.stale);
    });
    expect(result.current.count(RowState.live)).toBe(1);
    expect(result.current.worst).toBe(RowState.stale);

    act(() => {
      tally.delete("b");
    });
    expect(result.current.worst).toBe(RowState.live);
  });
});
