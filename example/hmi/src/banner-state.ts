import { ConnectionState, PlcConnection, type PlcConnectionView } from "@twincat-ts/react";
import { action, makeObservable, observable, reaction } from "mobx";

/** How loudly the banner speaks; it always carries a glyph and a sentence as well. */
export const BannerTone = {
  error: "error",
  warning: "warning",
  neutral: "neutral",
  success: "success",
} as const;

/** One of the `BannerTone` values. */
export type BannerTone = (typeof BannerTone)[keyof typeof BannerTone];

/** What the connection banner shows at one moment. */
export class BannerMessage {
  /** State glyph, such as `●` or `⊘`. */
  readonly glyph: string;
  /** The sentence beside the glyph. */
  readonly text: string;
  readonly tone: BannerTone;

  constructor(glyph: string, text: string, tone: BannerTone) {
    this.glyph = glyph;
    this.text = text;
    this.tone = tone;
  }

  /** The ARIA role: errors interrupt as an alert, everything else is a polite status. */
  get role(): "alert" | "status" {
    return this.tone === BannerTone.error ? "alert" : "status";
  }

  /** The `aria-live` politeness that matches `role`. */
  get politeness(): "assertive" | "polite" {
    return this.role === "alert" ? "assertive" : "polite";
  }
}

/** Maps the gateway connection and the PLC status to the one banner message the page shows. */
export class BannerState {
  /** The gateway's websocket URL, as the banner names it. */
  readonly gatewayUrl: string;
  /** Whether the connection has been connecting or live, so a later `disconnected` is a drop or a failed attempt. */
  attempted = false;
  /** Whether the connection has been live at any time since the page loaded. */
  wasLive = false;
  /** Whether the socket has dropped since it was last live, so a connect attempt is a retry. */
  retrying = false;
  readonly #stopWatching: () => void;

  /** Watches `readState`, the open connection's state by default, from now on. */
  constructor(gatewayUrl: string, readState: () => ConnectionState = () => PlcConnection.currentState) {
    this.gatewayUrl = gatewayUrl;
    makeObservable(this, {
      attempted: observable,
      wasLive: observable,
      retrying: observable,
      noteState: action,
    });
    this.#stopWatching = reaction(
      readState,
      (state) => {
        this.noteState(state);
      },
      { fireImmediately: true },
    );
  }

  /** Records `state`, so a later `connecting` reads as a reconnect once the page has been live and as a retry after a drop. */
  noteState(state: ConnectionState): void {
    if (state === ConnectionState.disconnected) {
      this.retrying = this.attempted;
      return;
    }

    this.attempted = true;
    if (state === ConnectionState.live) {
      this.wasLive = true;
      this.retrying = false;
    }
  }

  /** The message for `view`, chosen by the first matching row of the banner table. */
  describe(view: PlcConnectionView): BannerMessage {
    if (view.state === ConnectionState.mismatched) {
      return new BannerMessage(
        "⊘",
        "Generated types don't match this PLC. Run twincat-ts gen and rebuild.",
        BannerTone.error,
      );
    }

    if (view.mismatched.length > 0) {
      return mismatchMessage(view.mismatched);
    }

    // A connection that has not started yet reports `disconnected`, which is not a drop.
    if (view.state === ConnectionState.disconnected && this.attempted) {
      return this.disconnectedMessage();
    }

    if (view.state !== ConnectionState.live) {
      return this.connectingMessage();
    }

    return this.liveMessage(view);
  }

  /** The message the live region speaks for `view`; a retry keeps the disconnected message, which already says it reconnects. */
  announce(view: PlcConnectionView): BannerMessage {
    const isRetry = this.retrying && view.state === ConnectionState.connecting && view.mismatched.length === 0;
    if (isRetry) {
      return this.disconnectedMessage();
    }

    return this.describe(view);
  }

  /** Stops watching the connection state. */
  dispose(): void {
    this.#stopWatching();
  }

  /** The disconnected message, which calls the values stale once the page has been live and says none arrived before then. */
  private disconnectedMessage(): BannerMessage {
    const values = this.wasLive ? "Values are stale." : "No values yet.";
    return new BannerMessage("○", `Gateway disconnected. Reconnecting automatically. ${values}`, BannerTone.error);
  }

  private connectingMessage(): BannerMessage {
    if (this.wasLive) {
      return new BannerMessage("◌", "Reconnecting to gateway…", BannerTone.neutral);
    }

    return new BannerMessage("◌", `Connecting to gateway at ${this.gatewayUrl}…`, BannerTone.neutral);
  }

  private liveMessage(view: PlcConnectionView): BannerMessage {
    switch (view.plc) {
      case "offline":
        return new BannerMessage("○", "PLC unreachable over ADS. Values are stale.", BannerTone.error);
      case "stop":
        return new BannerMessage(
          "◐",
          "PLC stopped. Values are frozen at their last notification.",
          BannerTone.warning,
        );
      case "run":
        return new BannerMessage("●", `Live · PLC running · ${this.gatewayUrl}`, BannerTone.success);
      case undefined:
        return new BannerMessage("◌", "Gateway connected. Waiting for the PLC status…", BannerTone.neutral);
    }
  }
}

/** Names the first mismatched path, since its row may be scrolled out of view or inside a closed struct. */
function mismatchMessage([first = "", ...others]: readonly string[]): BannerMessage {
  const more = others.length === 0 ? "" : ` and ${String(others.length)} more`;
  return new BannerMessage("⊘", `Types don't match the PLC for ${first}${more}.`, BannerTone.error);
}
