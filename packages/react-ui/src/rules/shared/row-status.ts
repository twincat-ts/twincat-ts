import { type LinkReader, LinkState } from "./link-reader.ts";
import type { PathUnreadable, StatusNode } from "./live-node.ts";
import { RowState } from "./row-state.ts";

/** Why a mismatched row takes no writes. */
const mismatchReason = "Writes are disabled while the HMI types don't match the PLC.";

/** Why an unreadable row takes no writes. */
const unreadableReason = "Disabled until the gateway delivers this path.";

/** Why a row without a value takes no writes. */
const waitingReason = "Disabled until the first reading arrives.";

/** The ADS error a handle on a `REFERENCE TO` with no target answers with. */
const unsetReferenceError = 1796;

/** How `meta.type.name` starts on a `REFERENCE TO` path. */
const referencePrefix = "REFERENCE TO ";

/** What an Unreadable row says in place of its value. */
export class UnreadableNote {
  /** The text in the value's place, such as `Reference not set (ADS 1796)`. */
  readonly text: string;
  /** What a screen reader reads after the state, such as `Reference not set`. */
  readonly spoken: string;

  private constructor(text: string, spoken: string) {
    this.text = text;
    this.spoken = spoken;
  }

  /** The note for `unreadable` on a path of the PLC type `typeName`. */
  static of({ reason, adsError }: PathUnreadable, typeName: string): UnreadableNote {
    if (adsError === unsetReferenceError && typeName.startsWith(referencePrefix)) {
      return new UnreadableNote(`Reference not set (ADS ${String(adsError)})`, "Reference not set");
    }

    const spoken = `Can't read: ${reason}`;
    const text = adsError === undefined ? spoken : `${spoken} (ADS ${String(adsError)})`;
    return new UnreadableNote(text, spoken);
  }
}

/** A row's state at one moment: how far its value can be trusted, when it arrived, and why writes are off. */
export class RowStatus {
  readonly state: RowState;
  /** When the shown value arrived, in ms since the epoch; `undefined` before any value. */
  readonly updatedAt: number | undefined;
  /** The sentence a disabled write control states, or `undefined` while writes are allowed. */
  readonly disabledReason: string | undefined;
  /** What the row says in place of its value while Unreadable; `undefined` in every other state. */
  readonly unreadable: UnreadableNote | undefined;

  constructor(
    state: RowState,
    updatedAt: number | undefined,
    disabledReason: string | undefined,
    unreadable?: UnreadableNote,
  ) {
    this.state = state;
    this.updatedAt = updatedAt;
    this.disabledReason = disabledReason;
    this.unreadable = unreadable;
  }

  /** The state of a row showing `node` while the gateway link is `link`, worst condition first. */
  static of(node: StatusNode, link: LinkReader): RowStatus {
    const update = node.lastUpdate;
    if (node.mismatched || link.state === LinkState.mismatched) {
      return new RowStatus(RowState.mismatch, update?.at, mismatchReason);
    }

    const unreadable = node.unreadable;
    if (unreadable !== undefined) {
      const note = UnreadableNote.of(unreadable, node.meta.type.name);
      return new RowStatus(RowState.unreadable, update?.at, unreadableReason, note);
    }

    if (update === undefined) {
      return new RowStatus(RowState.waiting, undefined, waitingReason);
    }

    const staleReason = staleReasonOf(link, update.current);
    if (staleReason !== undefined) {
      return new RowStatus(RowState.stale, update.at, staleReason);
    }

    return new RowStatus(RowState.live, update.at, undefined);
  }

  /** Whether writes are allowed. */
  get writable(): boolean {
    return this.disabledReason === undefined;
  }

  /** The arrival time as local `hh:mm:ss.mmm`, or `undefined` before any value. */
  get asOf(): string | undefined {
    if (this.updatedAt === undefined) {
      return undefined;
    }

    return clockTime(new Date(this.updatedAt));
  }

  /** Whether `other` shows the same state, time, reason and Unreadable text. */
  sameAs(other: RowStatus): boolean {
    return (
      this.state === other.state &&
      this.updatedAt === other.updatedAt &&
      this.disabledReason === other.disabledReason &&
      this.unreadable?.text === other.unreadable?.text
    );
  }
}

/** Why a row holding a value is not live, or `undefined` when every live condition holds. */
function staleReasonOf(link: LinkReader, current: boolean): string | undefined {
  switch (link.state) {
    case LinkState.disconnected:
      return "Disabled while the gateway is disconnected.";
    case LinkState.connecting:
      return "Disabled while the gateway connects.";
    case LinkState.live:
    case LinkState.mismatched:
      break;
  }

  switch (link.plc) {
    case "stop":
      return "Disabled while the PLC is stopped.";
    case "offline":
      return "Disabled while the PLC is unreachable over ADS.";
    case undefined:
      return "Disabled until the gateway reports the PLC state.";
    case "run":
      break;
  }

  if (!current) {
    return "Disabled until the value catches up after the reconnect.";
  }

  return undefined;
}

function clockTime(date: Date): string {
  const hours = pad(date.getHours(), 2);
  const minutes = pad(date.getMinutes(), 2);
  const seconds = pad(date.getSeconds(), 2);
  const milliseconds = pad(date.getMilliseconds(), 3);
  return `${hours}:${minutes}:${seconds}.${milliseconds}`;
}

function pad(part: number, width: number): string {
  return String(part).padStart(width, "0");
}
