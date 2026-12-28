/** A member name, or the PLC indices of one bracket group such as `[1,2]`. */
export type PathSegment = string | readonly number[];

const memberName = /^[A-Za-z_][A-Za-z0-9_]*$/;
const memberToken = /[A-Za-z_][A-Za-z0-9_]*/y;
const indexToken = /\[((?:0|-?[1-9][0-9]*)(?:,(?:0|-?[1-9][0-9]*))*)\]/y;

/** The symbol path for `segments`, such as `GVL.m[1,2].x`; throws on a segment the syntax cannot hold. */
export function formatPath(segments: readonly PathSegment[]): string {
  let path = "";
  for (const segment of segments) {
    path += typeof segment === "string" ? formatMember(segment, path) : formatIndices(segment);
  }

  return path;
}

/** The segments of a symbol path such as `MAIN.arr[-2]`; throws `SyntaxError` on malformed input. */
export function parsePath(path: string): PathSegment[] {
  const segments: PathSegment[] = [];
  let position = 0;
  while (position < path.length) {
    if (path[position] === "[") {
      const indices = matchAt(indexToken, path, position);
      segments.push(indices[1].split(",").map((text) => parseIndex(text, path)));
      position += indices[0].length;
      continue;
    }

    if (position > 0) {
      if (path[position] !== ".") {
        throw new SyntaxError(`Expected "." at ${String(position)} in "${path}".`);
      }

      position += 1;
    }

    const member = matchAt(memberToken, path, position);
    segments.push(member[0]);
    position += member[0].length;
  }

  return segments;
}

function formatMember(name: string, pathSoFar: string): string {
  if (!memberName.test(name)) {
    throw new Error(`"${name}" is not a valid member name.`);
  }

  return pathSoFar === "" ? name : `.${name}`;
}

function formatIndices(indices: readonly number[]): string {
  if (indices.length === 0) {
    throw new Error("An index segment needs at least one index.");
  }

  for (const index of indices) {
    if (!Number.isSafeInteger(index)) {
      throw new Error(`${String(index)} is not a valid array index.`);
    }
  }

  return `[${indices.join(",")}]`;
}

function matchAt(token: RegExp, path: string, position: number): [string, string] {
  token.lastIndex = position;
  const match = token.exec(path);
  if (match === null) {
    throw new SyntaxError(`Unexpected character at ${String(position)} in "${path}".`);
  }

  return [match[0], match[1] ?? ""];
}

function parseIndex(text: string, path: string): number {
  const index = Number(text);
  if (!Number.isSafeInteger(index)) {
    throw new SyntaxError(`Index ${text} in "${path}" is out of range.`);
  }

  return index;
}
