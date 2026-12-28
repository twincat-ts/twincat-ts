import { ReadOnlyMarks } from "../shared/read-only-marks.ts";

/** Marks that read only a node's own attributes, since a fake node has nothing above it. */
export const ownMarks = new ReadOnlyMarks((node, name) => node.meta.attributes[name] !== undefined);
