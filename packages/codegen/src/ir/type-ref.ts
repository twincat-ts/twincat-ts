/** A reference from a member, symbol or data type to a type by name, possibly through a pointer or reference. */
export class TypeRef {
  /** Type name as the `.tmc` spells it, such as `UDINT`, `STRING(80)` or `ST_Axis`. */
  readonly name: string;
  /** Type GUID, when the `.tmc` states one. */
  readonly guid: string | undefined;
  /** Library namespace, such as `Tc2_MC2`, when the type comes from a library. */
  readonly namespace: string | undefined;
  /** Levels of `POINTER TO` around the named type; 0 for a plain value. */
  readonly pointerDepth: number;
  /** Whether the reference is a `REFERENCE TO` the named type. */
  readonly isReference: boolean;

  constructor(fields: TypeRefFields) {
    this.name = fields.name;
    this.guid = fields.guid;
    this.namespace = fields.namespace;
    this.pointerDepth = fields.pointerDepth;
    this.isReference = fields.isReference;
  }

  /** Whether the reference is a `POINTER TO` the named type. */
  get isPointer(): boolean {
    return this.pointerDepth > 0;
  }
}

type TypeRefFields = Pick<TypeRef, "name" | "guid" | "namespace" | "pointerDepth" | "isReference">;
