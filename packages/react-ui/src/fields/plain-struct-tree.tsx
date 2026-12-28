import { useLiveValue } from "../hooks/use-live-value.ts";
import { useNodeText } from "../hooks/use-node-text.ts";
import { type StructTree, TreeBranch, type TreeEntry, type TreeLeaf } from "../rules/structures/struct-tree.ts";
import { StateMark } from "./state-mark.tsx";

/** The struct a plain tree draws. */
export interface PlainStructTreeProps {
  /** Build it with `ReadOnlyMarks` over `carriesAttribute`, so a mark on a parent shows. */
  readonly tree: StructTree;
  /** Passed to the root element. */
  readonly className?: string | undefined;
}

/** A read-only default for a struct: its path, what the PLC marks, then one line per leaf in native nested lists. */
export function PlainStructTree({ tree, className }: PlainStructTreeProps) {
  const note = tree.readOnlyNote;

  return (
    <div className={className} data-part="struct-tree">
      <code data-part="label">{tree.root.path}</code>
      {note !== undefined && <p data-part="read-only-note">{note}</p>}
      <TreeLines entries={tree.entries} />
    </div>
  );
}

/** Entries one level down, each a leaf line or a branch. */
function TreeLines({ entries }: { readonly entries: readonly TreeEntry[] }) {
  return (
    <ul data-part="tree-lines">
      {entries.map((entry) => (
        <li key={entry.node.path}>{entry instanceof TreeBranch ? <BranchLines branch={entry} /> : <LeafLine leaf={entry} />}</li>
      ))}
    </ul>
  );
}

/** A branch that opens and closes natively, starting closed when it holds many leaves. */
function BranchLines({ branch }: { readonly branch: TreeBranch }) {
  return (
    <details data-part="tree-branch" open={!branch.startsCollapsed}>
      <summary>
        <code>{branch.label}</code> : {branch.node.meta.type.name}
      </summary>
      <TreeLines entries={branch.children} />
    </details>
  );
}

/** One leaf's line: its path below the root, any read-only label, its value or the message in its place, and its state. */
function LeafLine({ leaf }: { readonly leaf: TreeLeaf }) {
  const reading = useLiveValue(leaf.node);
  const text = useNodeText(reading, leaf.formatter);

  return (
    <span data-part="tree-leaf" data-state={reading.state} data-stale={text.stale || undefined}>
      <code data-part="label">{leaf.label === "" ? "value" : leaf.label}</code>
      {leaf.readOnlyLabel !== undefined && <span data-part="read-only-label"> {leaf.readOnlyLabel}</span>}{" "}
      <code data-part="value">{text.message ?? text.text}</code> <StateMark status={reading.status} />
    </span>
  );
}
