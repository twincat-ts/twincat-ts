/** Raised by a read, write or subscribe on a path whose PLC types differ from the generated ones. */
export class DriftError extends Error {
  /** The mismatched path. */
  readonly path: string;

  constructor(path: string) {
    super(`"${path}" no longer matches the generated types.`);
    this.name = "DriftError";
    this.path = path;
  }
}
