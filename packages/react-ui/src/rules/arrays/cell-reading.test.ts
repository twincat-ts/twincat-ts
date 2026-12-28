import { describe, expect, it } from "vitest";

import { GridCell } from "./array-grid.ts";
import { CellAddress } from "./cell-address.ts";
import { CellReading } from "./cell-reading.ts";

const address = new CellAddress(new GridCell([-1, 2], 5, 5), undefined);

describe("CellReading", () => {
  it("names a matching numeric cell by its PLC index", () => {
    const reading = new CellReading(address, "5", true);

    expect(reading.mark).toBe("✓");
    expect(reading.name).toBe("Element [-1, 2]: 5, matches flat index");
  });

  it("names the flat index a mismatching cell should hold", () => {
    const reading = new CellReading(address, "99", false);

    expect(reading.mark).toBe("✗");
    expect(reading.name).toBe("Element [-1, 2]: 99, does not match flat index 5");
  });

  it("shows no check mark for an array without one", () => {
    const reading = new CellReading(address, "TRUE", undefined);

    expect(reading.mark).toBeUndefined();
    expect(reading.name).toBe("Element [-1, 2]: TRUE");
  });

  it("marks an absent element instead of showing a default", () => {
    const reading = new CellReading(address, undefined, undefined);

    expect(reading.text).toBe("?");
  });
});
