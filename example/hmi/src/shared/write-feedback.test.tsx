// @vitest-environment jsdom
import { WriteStatus } from "@twincat-ts/react-ui";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MountedRows } from "./mounted-rows.tsx";
import { WriteFeedback } from "./write-feedback.tsx";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const rows = new MountedRows();

afterEach(() => {
  rows.unmountAll();
});

/** The feedback paragraph `status` draws. */
function lineFor(status: WriteStatus<number>): HTMLParagraphElement | null {
  const host = rows.mount(<WriteFeedback status={status} onDismiss={() => true} />);
  return host.querySelector("p");
}

describe("WriteFeedback", () => {
  it("draws a failed write in the destructive colour and keeps its glyph", () => {
    const line = lineFor(WriteStatus.failed("ADS error 1793"));

    expect(line?.className).toContain("text-destructive");
    expect(line?.textContent).toMatch(/^✗ Failed: ADS error 1793/u);
  });

  it("leaves an unconfirmed note in the surrounding colour", () => {
    const line = lineFor(WriteStatus.unconfirmed(1000));

    expect(line?.className).not.toContain("text-destructive");
    expect(line?.textContent).toMatch(/^ⓘ /u);
  });

  it("draws no line while a write is in flight", () => {
    const line = lineFor(WriteStatus.slow(5));

    expect(line).toBeNull();
  });
});
