import { describe, expect, it } from "vitest";

import { Rotation } from "./rotation.ts";

describe("Rotation", () => {
  it("takes every item once before it repeats one", () => {
    const rotation = new Rotation<string>();
    const items = ["a", "b", "c"];

    expect(rotation.take(items, 2)).toEqual(["a", "b"]);
    expect(rotation.take(items, 2)).toEqual(["c", "a"]);
    expect(rotation.take(items, 2)).toEqual(["b", "c"]);
  });

  it("takes no item twice in one turn", () => {
    const rotation = new Rotation<string>();

    expect(rotation.take(["a", "b"], 5)).toEqual(["a", "b"]);
  });

  it("forgets an item that left, and puts a new one behind those waiting", () => {
    const rotation = new Rotation<string>();
    rotation.take(["a", "b", "c"], 1);

    expect(rotation.take(["a", "c", "d"], 2)).toEqual(["c", "a"]);
    expect(rotation.take(["a", "c", "d"], 1)).toEqual(["d"]);
  });
});
