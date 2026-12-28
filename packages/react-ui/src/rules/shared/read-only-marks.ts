import type { NodeMeta } from "@twincat-ts/protocol";

/** Anything with pragmas to read; every generated node fits. */
interface AttributedNode {
  readonly meta: NodeMeta;
}

/** Whether a node, or anything above it in its tree, carries an attribute in `meta.attributes`. */
type CarriesAttribute = (node: AttributedNode, name: string) => boolean;

/** The PLC's read-only mark: which nodes it covers, and what the page says about them. */
export class ReadOnlyMarks {
  /** The attribute that marks a node read-only. */
  static readonly attribute = "hmiReadOnly";
  /** Why a marked value row takes no writes. */
  static readonly valueNote = "Read-only: the PLC marks this value hmiReadOnly.";
  /** Why a marked array takes no writes. */
  static readonly arrayNote = "Read-only: the PLC marks this array hmiReadOnly.";
  /** Why a tree under a marked root takes no writes; a union draws as a struct, so it says `symbol`. */
  static readonly symbolNote = "Read-only: the PLC marks this symbol hmiReadOnly.";
  /** What a tree with a marked member or branch says under its head. */
  static readonly membersNote = "Members shown (read-only) are marked hmiReadOnly by the PLC; each other member goes by its own path.";
  /** What follows the name of a leaf a mark inside its tree covers. */
  static readonly leafLabel = "(read-only)";
  readonly #carries: CarriesAttribute;

  /** @param carries The bindings' check, which can see above a node. */
  constructor(carries: CarriesAttribute) {
    this.#carries = carries;
  }

  /** Whether the mark is on `node` or on anything above it. */
  covers(node: AttributedNode): boolean {
    return this.#carries(node, ReadOnlyMarks.attribute);
  }
}
