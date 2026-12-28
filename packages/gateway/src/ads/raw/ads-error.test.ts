import { describe, expect, it } from "vitest";

import { adsErrorCode } from "./ads-error.ts";
import { FakeAdsError } from "./fake-ads-client.ts";

describe("adsErrorCode", () => {
  it("reads the code of an ads-client error", () => {
    expect(adsErrorCode(new FakeAdsError(1796))).toBe(1796);
  });

  it("is undefined for an error that carries no numeric ADS code", () => {
    const textCode = Object.assign(new Error("ADS error."), { adsError: { errorCode: "1796" } });
    const noCode = Object.assign(new Error("ADS error."), { adsError: {} });

    expect(adsErrorCode(new Error("ADS error 1796."))).toBeUndefined();
    expect(adsErrorCode({ adsError: { errorCode: 1796 } })).toBeUndefined();
    expect(adsErrorCode(textCode)).toBeUndefined();
    expect(adsErrorCode(noCode)).toBeUndefined();
  });
});
