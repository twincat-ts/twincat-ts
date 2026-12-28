import { ConnectionState, type PlcConnectionView, type PlcRunState } from "@twincat-ts/react";
import { type IObservableValue, observable, runInAction } from "mobx";
import { afterEach, describe, expect, it } from "vitest";

import { BannerState, BannerTone } from "./banner-state.ts";

const url = "ws://127.0.0.1:8851";

/** A banner over a settable connection state, starting at `initial`. */
class BannerFixture {
  readonly state: IObservableValue<ConnectionState>;
  readonly banner: BannerState;

  constructor(initial: ConnectionState = ConnectionState.connecting) {
    this.state = observable.box(initial);
    this.banner = new BannerState(url, () => this.state.get());
  }

  /** Moves the watched connection to `state`. */
  enter(state: ConnectionState): void {
    runInAction(() => {
      this.state.set(state);
    });
  }

  /** The banner's message for the current state, `plc` and `mismatched`. */
  message(plc: PlcRunState | undefined, mismatched: readonly string[] = []) {
    const view: PlcConnectionView = { state: this.state.get(), plc, mismatched };
    return this.banner.describe(view);
  }

  /** What the banner's live region speaks for the current state, with no PLC status. */
  announcement() {
    const view: PlcConnectionView = { state: this.state.get(), plc: undefined, mismatched: [] };
    return this.banner.announce(view);
  }
}

describe("BannerState", () => {
  let fixture = new BannerFixture();

  afterEach(() => {
    fixture.banner.dispose();
    fixture = new BannerFixture();
  });

  it("shows the types-hash error when the connection reports a mismatch", () => {
    fixture.enter(ConnectionState.mismatched);

    const message = fixture.message("run");

    expect(message.glyph).toBe("⊘");
    expect(message.text).toBe("Generated types don't match this PLC. Run twincat-ts gen and rebuild.");
    expect(message.tone).toBe(BannerTone.error);
    expect(message.role).toBe("alert");
  });

  it("names the first mismatched path and counts the others, ahead of every connection row", () => {
    fixture.enter(ConnectionState.live);

    const several = fixture.message("run", ["MAIN.a", "MAIN.b", "MAIN.c"]);
    const one = fixture.message("stop", ["MAIN.a"]);

    expect(several.glyph).toBe("⊘");
    expect(several.text).toBe("Types don't match the PLC for MAIN.a and 2 more.");
    expect(several.tone).toBe(BannerTone.error);
    expect(one.text).toBe("Types don't match the PLC for MAIN.a.");
  });

  it("shows the gateway as disconnected and the values as stale once the page has been live", () => {
    fixture.enter(ConnectionState.live);
    fixture.enter(ConnectionState.disconnected);

    const message = fixture.message(undefined);

    expect(message.glyph).toBe("○");
    expect(message.text).toBe("Gateway disconnected. Reconnecting automatically. Values are stale.");
    expect(message.tone).toBe(BannerTone.error);
    expect(message.role).toBe("alert");
    expect(message.politeness).toBe("assertive");
  });

  it("says no values arrived when the gateway disconnects before the page was ever live", () => {
    fixture.enter(ConnectionState.disconnected);

    const message = fixture.message(undefined);

    expect(message.glyph).toBe("○");
    expect(message.text).toBe("Gateway disconnected. Reconnecting automatically. No values yet.");
    expect(message.tone).toBe(BannerTone.error);
    expect(message.role).toBe("alert");
  });

  it("shows the PLC as unreachable when the gateway reports it offline", () => {
    fixture.enter(ConnectionState.live);

    const message = fixture.message("offline");

    expect(message.glyph).toBe("○");
    expect(message.text).toBe("PLC unreachable over ADS. Values are stale.");
    expect(message.tone).toBe(BannerTone.error);
  });

  it("warns that values are frozen while the PLC is stopped", () => {
    fixture.enter(ConnectionState.live);

    const message = fixture.message("stop");

    expect(message.glyph).toBe("◐");
    expect(message.text).toBe("PLC stopped. Values are frozen at their last notification.");
    expect(message.tone).toBe(BannerTone.warning);
    expect(message.role).toBe("status");
  });

  it("names the gateway URL while connecting for the first time", () => {
    const first = fixture.message(undefined);
    fixture.enter(ConnectionState.disconnected);
    fixture.enter(ConnectionState.connecting);

    const retry = fixture.message(undefined);

    expect(first.glyph).toBe("◌");
    expect(first.text).toBe(`Connecting to gateway at ${url}…`);
    expect(first.tone).toBe(BannerTone.neutral);
    expect(retry.text).toBe(`Connecting to gateway at ${url}…`);
  });

  it("reads a connect after the page has been live as a reconnect", () => {
    fixture.enter(ConnectionState.live);
    fixture.enter(ConnectionState.disconnected);
    fixture.enter(ConnectionState.connecting);

    const message = fixture.message(undefined);

    expect(message.glyph).toBe("◌");
    expect(message.text).toBe("Reconnecting to gateway…");
    expect(message.tone).toBe(BannerTone.neutral);
  });

  it("keeps announcing one drop while reconnect attempts fail", () => {
    fixture.enter(ConnectionState.live);
    fixture.enter(ConnectionState.disconnected);
    const dropped = fixture.announcement();

    fixture.enter(ConnectionState.connecting);
    const retry = fixture.announcement();
    const shown = fixture.message(undefined);

    fixture.enter(ConnectionState.disconnected);
    const again = fixture.announcement();

    expect(dropped.text).toBe("Gateway disconnected. Reconnecting automatically. Values are stale.");
    expect(retry.text).toBe(dropped.text);
    expect(retry.role).toBe("alert");
    expect(shown.text).toBe("Reconnecting to gateway…");
    expect(again.text).toBe(dropped.text);
    expect(again.role).toBe("alert");
  });

  it("announces the first connect, and a connect once live again, as shown", () => {
    const first = fixture.announcement();
    fixture.enter(ConnectionState.disconnected);
    fixture.enter(ConnectionState.live);
    fixture.enter(ConnectionState.connecting);

    const later = fixture.announcement();

    expect(first.text).toBe(`Connecting to gateway at ${url}…`);
    expect(first.role).toBe("status");
    expect(first.politeness).toBe("polite");
    expect(later.text).toBe("Reconnecting to gateway…");
  });

  it("reads the disconnected state before the first connect as no drop", () => {
    const early = new BannerFixture(ConnectionState.disconnected);
    const before = early.announcement();
    const shownBefore = early.message(undefined);

    early.enter(ConnectionState.connecting);
    const connecting = early.announcement();
    const retrying = early.banner.retrying;

    early.enter(ConnectionState.live);
    const live = early.announcement();
    early.banner.dispose();

    expect(before.text).toBe(`Connecting to gateway at ${url}…`);
    expect(before.role).toBe("status");
    expect(shownBefore.text).toBe(before.text);
    expect(retrying).toBe(false);
    expect(connecting.text).toBe(`Connecting to gateway at ${url}…`);
    expect(connecting.role).toBe("status");
    expect(live.role).toBe("status");
    expect(live.text).toBe("Gateway connected. Waiting for the PLC status…");
  });

  it("shows a gateway that is down at load as disconnected once the first attempt fails", () => {
    const early = new BannerFixture(ConnectionState.disconnected);
    early.enter(ConnectionState.connecting);
    early.enter(ConnectionState.disconnected);
    const shown = early.message(undefined);
    const spoken = early.announcement();

    early.enter(ConnectionState.connecting);
    const retry = early.announcement();
    early.banner.dispose();

    expect(shown.text).toBe("Gateway disconnected. Reconnecting automatically. No values yet.");
    expect(shown.role).toBe("alert");
    expect(spoken.text).toBe(shown.text);
    expect(retry.text).toBe(shown.text);
  });

  it("shows live with the PLC running", () => {
    fixture.enter(ConnectionState.live);

    const message = fixture.message("run");

    expect(message.glyph).toBe("●");
    expect(message.text).toBe(`Live · PLC running · ${url}`);
    expect(message.tone).toBe(BannerTone.success);
  });

  it("never shows live before the gateway reports the PLC state", () => {
    fixture.enter(ConnectionState.live);

    const message = fixture.message(undefined);

    expect(message.glyph).toBe("◌");
    expect(message.tone).toBe(BannerTone.neutral);
  });

  it("remembers a live state it watched before the first describe", () => {
    const banner = new BannerState(url, () => ConnectionState.live);
    const view: PlcConnectionView = { state: ConnectionState.connecting, plc: undefined, mismatched: [] };

    const message = banner.describe(view);
    banner.dispose();

    expect(banner.wasLive).toBe(true);
    expect(message.text).toBe("Reconnecting to gateway…");
  });
});
