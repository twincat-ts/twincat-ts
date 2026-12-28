import { describe, expect, it } from "vitest";

import { GridCell } from "./array-grid.ts";
import { CellAddress } from "./cell-address.ts";

describe("CellAddress", () => {
  it("takes a flat element's index and label from its cell", () => {
    const address = new CellAddress(new GridCell([-1, 2], 4, 4), undefined);

    expect(address.flatIndex).toBe(4);
    expect(address.label).toBe("[-1, 2]");
  });

  it("chains the outer and inner indices of an array of arrays", () => {
    const address = new CellAddress(new GridCell([1], 2, 2), new GridCell([3], 2, 6));

    expect(address.flatIndex).toBe(6);
    expect(address.label).toBe("[1][3]");
  });
});
