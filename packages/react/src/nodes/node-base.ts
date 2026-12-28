import { type ElementDescriptor, formatPath, type NodeMeta, type PathSegment } from "@twincat-ts/protocol";

import { useNode } from "../react/use-node.ts";
import type { PathUnreadable, Sample } from "../store/path-atom.ts";
import type { PlcStore } from "../store/plc-store.ts";
import type { StoreBinding } from "./store-binding.ts";
import { fromWire, toWire } from "./value-shape.ts";

/** Builds the node for `descriptor` at `place`, choosing its class by `kind`. */
export type BuildNode = (descriptor: ElementDescriptor, place: NodePlace) => NodeBase<unknown>;

/** Where a node sits in its tree, and what it shares with every other node there. */
export interface NodePlace {
  /** The store binding shared by the whole tree. */
  readonly binding: StoreBinding;
  readonly build: BuildNode;
  /** The enclosing node, or `undefined` for a top-level namespace. */
  readonly parent: NodeBase<unknown> | undefined;
  /** Path segments from the root down to this node. */
  readonly segments: readonly PathSegment[];
}

interface Materialized<T> {
  readonly sample: Sample;
  readonly value: T;
}

/** A PLC symbol in the generated tree: its path, static metadata, live value, and one-shot read and write. */
export abstract class NodeBase<T> {
  /** The symbol path, such as `MAIN.arr[5].x`. */
  readonly path: string;
  /** Comment and pragmas of the member and of its type. */
  readonly meta: NodeMeta;
  readonly #descriptor: ElementDescriptor;
  readonly #place: NodePlace;
  #materialized: Materialized<T> | undefined = undefined;
  #lastUpdate: { readonly sample: Sample; readonly update: { at: number; current: boolean } } | undefined = undefined;

  constructor(descriptor: ElementDescriptor, place: NodePlace) {
    this.path = formatPath(place.segments);
    this.meta = descriptor.meta;
    this.#descriptor = descriptor;
    this.#place = place;
  }

  /** Whether `node`, or anything above it in its tree, carries attribute `name`; a node from elsewhere answers from its own `meta`. */
  static carriesAttribute(node: { readonly meta: NodeMeta }, name: string): boolean {
    if (Object.hasOwn(node.meta.attributes, name)) {
      return true;
    }

    if (!(#place in node)) {
      return false;
    }

    const parent = node.#place.parent;
    return parent !== undefined && NodeBase.carriesAttribute(parent, name);
  }

  /** The latest value from the gateway, or `undefined` before one arrives or a store is bound; observing it subscribes the path. */
  get value(): T | undefined {
    const sample = this.#place.binding.store?.sample(this.path);
    if (sample === undefined) {
      return undefined;
    }

    if (sample !== this.#materialized?.sample) {
      this.#materialized = { sample, value: this.#fromWire(sample.value) };
    }

    return this.#materialized.value;
  }

  /**
   * When the latest value arrived (`at`, ms since the epoch), and whether it is `current`: received this session, the PLC neither `stop` nor `offline`, and no move between `run` and either since.
   * `undefined` before a value arrives or a store is bound; observing it subscribes the path.
   */
  get lastUpdate(): { at: number; current: boolean } | undefined {
    const store = this.#place.binding.store;
    const sample = store?.sample(this.path);
    if (store === undefined || sample === undefined) {
      return undefined;
    }

    const current = isCurrent(sample, store);
    if (sample !== this.#lastUpdate?.sample || current !== this.#lastUpdate.update.current) {
      this.#lastUpdate = { sample, update: { at: sample.at, current } };
    }

    return this.#lastUpdate.update;
  }

  /** React hook: the live value, re-rendering the component on each change; `undefined` until one arrives. */
  use(): T | undefined {
    return useNode(this);
  }

  /** Whether the gateway reports this node's path, or an enclosing one, as no longer matching the generated types. */
  get mismatched(): boolean {
    const store = this.#place.binding.store;
    if (store === undefined) {
      return false;
    }

    return store.isMismatched(this.path) || (this.#place.parent?.mismatched ?? false);
  }

  /** Why the gateway could not subscribe this node's path, until a live update, a `readable`, the next `hello` or release clears it; a read does not; observing it subscribes the path. */
  get unreadable(): PathUnreadable | undefined {
    return this.#place.binding.store?.unreadable(this.path);
  }

  /** Writes `value` to this node's path; `.value` changes only when the gateway reports it back. */
  async set(value: T): Promise<void> {
    const store = this.#place.binding.require("write", this.path);
    await store.write(this.path, toWire(this.#descriptor, value));
  }

  /** The value at this node's path, read once without subscribing. */
  async read(): Promise<T> {
    const store = this.#place.binding.require("read", this.path);
    const raw = await store.read(this.path);
    return this.#fromWire(raw);
  }

  /** Builds the child at `segment` below this node; nothing is sent until its value is observed. */
  protected buildChild(descriptor: ElementDescriptor, segment: PathSegment): NodeBase<unknown> {
    const place: NodePlace = {
      ...this.#place,
      parent: this,
      segments: [...this.#place.segments, segment],
    };
    return this.#place.build(descriptor, place);
  }

  #fromWire(raw: unknown): T {
    return fromWire(this.#descriptor, raw) as T;
  }
}

/** Whether `node`, or anything above it in its tree, carries attribute `name` in `meta.attributes`. */
export function carriesAttribute(node: { readonly meta: NodeMeta }, name: string): boolean {
  return NodeBase.carriesAttribute(node, name);
}

function isCurrent(sample: Sample, store: PlcStore): boolean {
  const running = store.plcState !== "stop" && store.plcState !== "offline";
  return running && sample.session === store.currentSession && sample.runPhase === store.currentRunPhase;
}
