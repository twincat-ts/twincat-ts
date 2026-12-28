/** Whether two PLC values are equal, member by member for arrays and structs; `-0` and `0` differ, as their bytes do. */
export function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }

  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) {
    return false;
  }

  const members = new Map<string, unknown>(Object.entries(left));
  const others = Object.entries(right);
  return members.size === others.length && others.every(([name, value]) => members.has(name) && sameValue(members.get(name), value));
}
