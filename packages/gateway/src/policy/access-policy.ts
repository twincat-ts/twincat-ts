/** Decides, before each operation, whether a client may read or write a symbol path. */
export interface AccessPolicy {
  /** True when a client may read or subscribe to `path`. */
  allowRead(path: string): boolean | Promise<boolean>;

  /** True when a client may write `value` to `path`. */
  allowWrite(path: string, value: unknown): boolean | Promise<boolean>;
}

/** The policy a gateway uses unless given one: every read and write is allowed. */
export class AllowAllPolicy implements AccessPolicy {
  allowRead(): boolean {
    return true;
  }

  allowWrite(): boolean {
    return true;
  }
}
