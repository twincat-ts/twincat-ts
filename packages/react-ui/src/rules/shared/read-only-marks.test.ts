import { describe, expect, it } from "vitest";

import { FakeLiveNode } from "../testing/fake-live-node.ts";
import { ReadOnlyMarks } from "./read-only-marks.ts";

describe("ReadOnlyMarks", () => {
  it("asks the check it was given about the hmiReadOnly attribute", () => {
    const asked: string[] = [];
    const marks = new ReadOnlyMarks((node, name) => {
      asked.push(name);
      return node.meta.type.name === "ST_Marked";
    });

    expect(marks.covers(new FakeLiveNode("MAIN.marked", "ST_Marked"))).toBe(true);
    expect(marks.covers(new FakeLiveNode("MAIN.plain", "ST_Plain"))).toBe(false);
    expect(asked).toEqual(["hmiReadOnly", "hmiReadOnly"]);
  });

  it("holds the notes as the UX spec words them", () => {
    expect(ReadOnlyMarks.valueNote).toBe("Read-only: the PLC marks this value hmiReadOnly.");
    expect(ReadOnlyMarks.arrayNote).toBe("Read-only: the PLC marks this array hmiReadOnly.");
    expect(ReadOnlyMarks.symbolNote).toBe("Read-only: the PLC marks this symbol hmiReadOnly.");
    expect(ReadOnlyMarks.membersNote).toBe("Members shown (read-only) are marked hmiReadOnly by the PLC; each other member goes by its own path.");
    expect(ReadOnlyMarks.leafLabel).toBe("(read-only)");
  });
});
