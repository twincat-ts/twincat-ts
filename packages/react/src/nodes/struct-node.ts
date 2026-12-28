import type { StructDescriptor } from "@twincat-ts/protocol";

import { MemberNodes } from "./member-nodes.ts";
import { NodeBase, type NodePlace } from "./node-base.ts";

/** The descriptor a struct node is built from; an array element has no segment. */
export type StructShape = Omit<StructDescriptor, "segment">;

/**
 * A struct or function block node whose member nodes are properties, built on first access.
 * A member whose name is already node API, such as `value`, is typed in `Shadowed` and reachable only through `member`.
 */
class StructNodeClass<T, Members extends object, Shadowed extends object = object> extends NodeBase<T> {
  readonly #members: MemberNodes;

  constructor(descriptor: StructShape, place: NodePlace) {
    super(descriptor, place);
    this.#members = new MemberNodes(descriptor.members, (member) => this.buildChild(member, member.segment));
    this.#members.exposeOn(this);
  }

  /** The member nodes in declaration order; builds any not built yet. */
  get members(): NodeBase<unknown>[] {
    return this.#members.names.map((name) => this.#members.get(name));
  }

  /** The node of member `name`; throws when the struct has no such member. */
  member<K extends (keyof Members | keyof Shadowed) & string>(name: K): (Members & Shadowed)[K] {
    return this.#members.get(name) as (Members & Shadowed)[K];
  }
}

/** A struct node with value type `T`; `Members` are properties, and `Shadowed` members are reachable only through `member`. */
export type StructNode<T, Members extends object = object, Shadowed extends object = object> =
  StructNodeClass<T, Members, Shadowed> & Readonly<Members>;

/** The struct node class; its instances carry their member nodes as properties. */
export const StructNode = StructNodeClass;
