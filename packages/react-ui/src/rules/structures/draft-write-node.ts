import type { LiveNode, NodeUpdate } from "../shared/live-node.ts";
import { sameValue } from "../shared/same-value.ts";
import type { WritableNode } from "../shared/write-model.ts";
import type { StructDraft } from "./struct-draft.ts";

/** Why a draft was not sent over a struct with no value to fill it in from. */
const noLiveValueMessage = "the struct has no live value, so nothing was sent.";

/** A struct root that takes a draft as its write, filled in from the live value at that moment. */
export class DraftWriteNode implements WritableNode<StructDraft> {
  readonly #root: LiveNode<unknown>;

  constructor(root: LiveNode<unknown>) {
    this.#root = root;
  }

  get path(): string {
    return this.#root.path;
  }

  get lastUpdate(): NodeUpdate | undefined {
    return this.#root.lastUpdate;
  }

  /** Whether the live struct already holds every change. */
  holds(draft: StructDraft): boolean {
    const live = this.#live;
    return live !== undefined && sameValue(live, draft.over(live));
  }

  /** Sends the live struct with the draft's changes in one `.set()` of the root. */
  async set(draft: StructDraft): Promise<void> {
    const live = this.#live;
    if (live === undefined) {
      throw new Error(noLiveValueMessage);
    }

    await this.#root.set(draft.over(live));
  }

  get #live(): object | undefined {
    const value = this.#root.value;
    return typeof value === "object" && value !== null ? value : undefined;
  }
}
