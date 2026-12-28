import type { LayoutMember, UnionLayout } from "@twincat-ts/protocol";

import { CodecError } from "./base-coders.ts";

/** Applies the union write rule: one member, encoded into the union's zero-filled region. */
export class UnionCoder {
  readonly #layout: UnionLayout;

  constructor(layout: UnionLayout) {
    this.#layout = layout;
  }

  /** The member a write of `value` encodes: the largest one it holds, the first declared on a tie. */
  writeMember(value: Readonly<Record<string, unknown>>, path: string): LayoutMember {
    for (const key of Object.keys(value)) {
      if (!this.#layout.members.some((member) => member.name === key)) {
        throw new CodecError(`${path}.${key}`, "is not a member of the union.");
      }
    }

    let chosen: LayoutMember | undefined;
    for (const member of this.#layout.members) {
      if (!Object.hasOwn(value, member.name)) {
        continue;
      }

      if (chosen === undefined || member.bitSize > chosen.bitSize) {
        chosen = member;
      }
    }

    if (chosen === undefined) {
      throw new CodecError(path, "a union write needs one member.");
    }

    return chosen;
  }
}
