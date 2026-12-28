import { describe, expect, it } from "vitest";

import { PlcState, PlcStateChange } from "./plc-state.ts";

const transitions: [PlcState, PlcState, boolean, boolean][] = [
  [PlcState.stop, PlcState.run, true, false],
  [PlcState.offline, PlcState.run, true, false],
  [PlcState.run, PlcState.stop, false, true],
  [PlcState.run, PlcState.offline, false, true],
  [PlcState.stop, PlcState.offline, false, false],
  [PlcState.offline, PlcState.stop, false, false],
];

describe("PlcState", () => {
  it("matches the states the status message carries", () => {
    expect(Object.values(PlcState)).toEqual(["run", "stop", "offline"]);
  });
});

describe("PlcStateChange", () => {
  it.each(transitions)("from %s to %s", (previous, current, enteredRun, leftRun) => {
    const change = new PlcStateChange(previous, current);

    expect(change.previous).toBe(previous);
    expect(change.current).toBe(current);
    expect(change.enteredRun).toBe(enteredRun);
    expect(change.leftRun).toBe(leftRun);
  });
});
