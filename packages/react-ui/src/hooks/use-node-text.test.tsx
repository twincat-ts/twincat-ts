// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LiveReading } from "../rules/shared/live-reading.ts";
import { RowState } from "../rules/shared/row-state.ts";
import { RowStatus } from "../rules/shared/row-status.ts";
import type { ValueFormatter } from "../rules/shared/value-formatter.ts";
import { useNodeText } from "./use-node-text.ts";

const decimal: ValueFormatter<number> = { text: (value) => String(value) };
const liveSeven = new LiveReading(7, new RowStatus(RowState.live, 10, undefined));

describe("useNodeText", () => {
  afterEach(() => {
    cleanup();
  });

  it("states the reading's text through the formatter", () => {
    const { result } = renderHook(() => useNodeText(liveSeven, decimal));

    expect(result.current.text).toBe("7");
  });

  it("hands out the same text until the reading changes", () => {
    const { result, rerender } = renderHook(({ reading }) => useNodeText(reading, decimal), {
      initialProps: { reading: liveSeven },
    });
    const first = result.current;

    rerender({ reading: liveSeven });
    expect(result.current).toBe(first);

    rerender({ reading: new LiveReading(8, new RowStatus(RowState.live, 20, undefined)) });
    expect(result.current.text).toBe("8");
  });
});
