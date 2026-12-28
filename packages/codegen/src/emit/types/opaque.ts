import type { CodeWriter } from "../code-writer.ts";
import { stringLiteral } from "../identifiers.ts";

/** Name of the generated helper type that stands in for a PLC type the emitter cannot represent. */
export const opaqueHelperName = "Opaque";

/** Name of the generated `unique symbol` that brands an opaque value. */
export const opaqueBrandName = "opaque";

/** A PLC value the emitter could not represent, so it emitted an opaque type in its place. */
export class EmitWarning {
  /** What became opaque: a data type name or a dotted member path, such as `ST_ComponentF.PointerToStruct`. */
  readonly subject: string;
  /** Why the emitter could not represent it, as a sentence. */
  readonly reason: string;

  constructor(subject: string, reason: string) {
    this.subject = subject;
    this.reason = reason;
  }

  /** The warning as one line, for the CLI to print. */
  toString(): string {
    return `${this.subject} is emitted as an opaque type: ${this.reason}`;
  }
}

/** Builds opaque type expressions and records one warning for each subject and reason. */
export class OpaqueTypes {
  readonly #helper: string;
  readonly #warnings = new Map<string, EmitWarning>();

  /** `helper` is how the emitted code refers to the `Opaque` helper, qualified when it lives in another module. */
  constructor(helper: string = opaqueHelperName) {
    this.#helper = helper;
  }

  /** Warnings recorded so far, in the order they first arose. */
  get warnings(): readonly EmitWarning[] {
    return [...this.#warnings.values()];
  }

  /** Whether any opaque type was emitted, so the output needs the helper. */
  get isUsed(): boolean {
    return this.#warnings.size > 0;
  }

  /** The opaque type for the PLC type `plcType`, recording a warning that `subject` is opaque because of `reason`. */
  expression(plcType: string, subject: string, reason: string): string {
    const warning = new EmitWarning(subject, reason);
    this.#warnings.set(warning.toString(), warning);
    return `${this.#helper}<${stringLiteral(plcType)}>`;
  }
}

/** Appends the declaration of the `Opaque` helper type and its brand. */
export function emitOpaqueHelper(writer: CodeWriter): void {
  writer.line(`declare const ${opaqueBrandName}: unique symbol;`);
  writer.blank();
  writer.docComment("Raw bytes of a PLC value whose type twincat-ts cannot represent; its fields are not decoded.");
  writer.line(
    `export type ${opaqueHelperName}<PlcType extends string> = Uint8Array & { readonly [${opaqueBrandName}]: PlcType };`,
  );
}
