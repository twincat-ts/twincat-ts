import { observe } from "@twincat-ts/react";

import type { LinkReader } from "../rules/shared/link-reader.ts";
import type { StatusNode } from "../rules/shared/live-node.ts";
import { RowStatus } from "../rules/shared/row-status.ts";
import { AppLink } from "./app-link.ts";

/** Follows one node's row status for a React view, handing out the same `RowStatus` while nothing changes. */
export class LiveStatus {
  readonly #node: StatusNode;
  readonly #link: LinkReader;
  #last: RowStatus | undefined = undefined;

  /** Follows `node` over `link`, the open connection's link by default. */
  constructor(node: StatusNode, link: LinkReader = new AppLink()) {
    this.#node = node;
    this.#link = link;
  }

  /** The current status, as `useSyncExternalStore` reads it; unchanged figures keep the earlier object. */
  readonly read = (): RowStatus => {
    const next = RowStatus.of(this.#node, this.#link);
    if (this.#last?.sameAs(next) === true) {
      return this.#last;
    }

    this.#last = next;
    return next;
  };

  /** Calls `onChange` on each new status while it keeps the path subscribed; returns the unsubscribe call. */
  readonly subscribe = (onChange: () => void): (() => void) => observe(this.read, onChange);
}
