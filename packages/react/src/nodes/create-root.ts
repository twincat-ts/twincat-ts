import type { ElementDescriptor, NodeDescriptor } from "@twincat-ts/protocol";

import type { PlcStore } from "../store/plc-store.ts";
import { ArrayNode } from "./array-node.ts";
import { LeafNode } from "./leaf-node.ts";
import { MemberNodes } from "./member-nodes.ts";
import type { NodeBase, NodePlace } from "./node-base.ts";
import { StoreBinding } from "./store-binding.ts";
import { StructNode } from "./struct-node.ts";

/** The generated descriptor of a whole target: its PLC namespaces (`MAIN`, GVLs) as struct descriptors. */
export interface RootDescriptor {
  /** Top-level namespaces in declaration order; the root itself has no segment and no meta. */
  readonly members: readonly NodeDescriptor[];
}

/** The top of a node tree: its namespaces as lazily built properties, and the store binding they share. */
class PlcRootClass {
  readonly #binding = new StoreBinding();

  constructor(descriptor: RootDescriptor) {
    const members = new MemberNodes(descriptor.members, (member) => {
      const place: NodePlace = {
        binding: this.#binding,
        build: buildNode,
        parent: undefined,
        segments: [member.segment],
      };
      return buildNode(member, place);
    });
    members.exposeOn(this);
  }

  /** Binds `store` to the tree under `root`; throws `TypeError` when `root` did not come from `createRoot`. */
  static bind(root: PlcRoot, store: PlcStore): void {
    if (!(#binding in root)) {
      throw new TypeError("bindStore expects a tree returned by createRoot.");
    }

    root.#binding.bind(store);
  }
}

/** A tree `createRoot` returned, typed by the generated tree `T`; only such a tree can be bound to a store. */
export type PlcRoot<T extends object = object> = PlcRootClass & T;

/** The node tree for `descriptor`; nodes are built as the tree is walked, and walking sends nothing. */
export function createRoot<T extends object>(descriptor: RootDescriptor): PlcRoot<T> {
  return new PlcRootClass(descriptor) as PlcRoot<T>;
}

/** Makes every node under `root` read and write through `store`, replacing any store bound before. */
export function bindStore(root: PlcRoot, store: PlcStore): void {
  PlcRootClass.bind(root, store);
}

function buildNode(descriptor: ElementDescriptor, place: NodePlace): NodeBase<unknown> {
  switch (descriptor.kind) {
    case "leaf":
      return new LeafNode(descriptor, place);
    case "struct":
      return new StructNode(descriptor, place);
    case "array":
      return new ArrayNode(descriptor, place);
  }
}
