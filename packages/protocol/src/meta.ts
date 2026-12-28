/** Pragma attributes by name; a flag-only pragma such as `{attribute 'hmiEditable'}` is `true`. */
export type Attributes = Readonly<Record<string, string | true>>;

/** Comment and pragmas declared on a PLC type. */
export interface TypeMeta {
  /** PLC type name, such as `LREAL` or `ST_Motor`. */
  readonly name: string;
  /** The type's comment, trimmed. */
  readonly comment: string | undefined;
  readonly attributes: Attributes;
}

/** Static comment and pragmas of a symbol tree node; member and type metadata stay separate. */
export interface NodeMeta {
  /** The member's comment, trimmed. */
  readonly comment: string | undefined;
  readonly attributes: Attributes;
  readonly type: TypeMeta;
}
