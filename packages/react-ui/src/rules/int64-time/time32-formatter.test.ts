import { describe, expect, it } from "vitest";

import { Time32Formatter } from "./time32-formatter.ts";
import { Time32Types } from "./time32-type.ts";

describe("Time32Formatter", () => {
  it("shows the value line the spec states for each type at max", () => {
    expect(new Time32Formatter(Time32Types.TIME).text(4294967295)).toBe("4294967295 · T#49d17h2m47s295ms");
    expect(new Time32Formatter(Time32Types.TOD).text(86399999)).toBe("86399999 · TOD#23:59:59.999");
    expect(new Time32Formatter(Time32Types.DATE).text(4294944000)).toBe("4294944000 · D#2106-02-07");
    expect(new Time32Formatter(Time32Types.DT).text(4294967295)).toBe("4294967295 · DT#2106-02-07-06:28:15");
  });

  it("shows 32 bits of hex", () => {
    const time = new Time32Formatter(Time32Types.TIME);

    expect(time.bytes(4294967295)).toBe("16#FFFF_FFFF");
    expect(time.bytes(1000)).toBe("16#0000_03E8");
  });

  it("shows a value that is no integer on its own", () => {
    const time = new Time32Formatter(Time32Types.TIME);

    expect(time.text(1.5)).toBe("1.5");
    expect(time.bytes(1.5)).toBeUndefined();
  });
});
