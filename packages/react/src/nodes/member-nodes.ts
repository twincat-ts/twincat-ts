import type { NodeDescriptor } from "@twincat-ts/protocol";

import type { NodeBase } from "./node-base.ts";

/** Named child nodes of a struct or of the root, each built on first access and kept. */
export class MemberNodes {
  readonly #descriptors: ReadonlyMap<string, NodeDescriptor>;
  readonly #nodes = new Map<string, NodeBase<unknown>>();
  readonly #build: (descriptor: NodeDescriptor) => NodeBase<unknown>;

  constructor(descriptors: readonly NodeDescriptor[], build: (descriptor: NodeDescriptor) => NodeBase<unknown>) {
    this.#descriptors = new Map(descriptors.map((descriptor) => [descriptor.segment, descriptor]));
    this.#build = build;
  }

  /** Member names in declaration order. */
  get names(): string[] {
    return [...this.#descriptors.keys()];
  }

  /** The node of member `name`, built on first access; throws when there is no such member. */
  get(name: string): NodeBase<unknown> {
    const existing = this.#nodes.get(name);
    if (existing !== undefined) {
      return existing;
    }

    const descriptor = this.#descriptors.get(name);
    if (descriptor === undefined) {
      throw new Error(`No member named "${name}".`);
    }

    const created = this.#build(descriptor);
    this.#nodes.set(name, created);
    return created;
  }

  /** Defines a lazy getter on `target` for each member whose name `target` does not already have. */
  exposeOn(target: object): void {
    for (const name of this.#descriptors.keys()) {
      if (name in target) {
        continue;
      }

      Object.defineProperty(target, name, {
        enumerable: true,
        get: () => this.get(name),
      });
    }
  }
}
