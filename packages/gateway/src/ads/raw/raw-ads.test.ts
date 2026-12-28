import type { Client } from "@twincat-ts/ads-client";
import { describe, expect, expectTypeOf, it } from "vitest";

import { AdsClientAdapter, type AdsClientSession } from "./ads-client-adapter.ts";
import { FakeAdsClient } from "./fake-ads-client.ts";
import { FakeRawAds } from "./fake-raw-ads.ts";
import type { RawAds } from "./raw-ads.ts";

describe("RawAds", () => {
  it("is implemented by FakeRawAds and AdsClientAdapter", () => {
    expectTypeOf<FakeRawAds>().toExtend<RawAds>();
    expectTypeOf<AdsClientAdapter>().toExtend<RawAds>();
  });

  it("takes an ads-client Client as the adapter's session", () => {
    expectTypeOf<Client>().toExtend<AdsClientSession>();
  });

  it.each([
    ["FakeRawAds", (): RawAds => new FakeRawAds()],
    ["AdsClientAdapter", (): RawAds => new AdsClientAdapter(new FakeAdsClient())],
  ])("resolves an unsubscribe of a notification %s never opened", async (_, create) => {
    const ads = create();
    await ads.connect();

    await expect(ads.unsubscribe({ id: 99, path: "MAIN.i" })).resolves.toBeUndefined();
  });
});
