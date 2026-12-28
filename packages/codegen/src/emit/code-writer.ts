const indentUnit = "  ";

/** Builds generated TypeScript line by line, with block indentation, blank-line control and JSDoc. */
export class CodeWriter {
  readonly #lines: string[] = [];
  #depth = 0;

  /** Appends `text` at the current indentation; an empty `text` appends an empty line. */
  line(text = ""): this {
    this.#lines.push(text === "" ? "" : indentUnit.repeat(this.#depth) + text);
    return this;
  }

  /** Appends one empty line, unless the output is empty or already ends with one. */
  blank(): this {
    const last = this.#lines.at(-1);
    if (last === undefined || last === "") {
      return this;
    }

    return this.line();
  }

  /** Appends `opener`, then `body`'s lines one level deeper, then `closer`. */
  block(opener: string, body: () => void, closer = "}"): this {
    this.line(opener);
    this.#depth += 1;
    body();
    this.#depth -= 1;
    return this.line(closer);
  }

  /** Appends `text` as a JSDoc comment, on one line when it fits; does nothing for an empty or undefined `text`. */
  docComment(text: string | undefined): this {
    const lines = (text ?? "").trim().split(/\r?\n/).map(escapeDocLine);
    if (lines.length === 1 && lines[0] === "") {
      return this;
    }

    if (lines.length === 1) {
      return this.line(`/** ${lines[0] ?? ""} */`);
    }

    this.line("/**");
    for (const docLine of lines) {
      this.line(docLine === "" ? " *" : ` * ${docLine}`);
    }

    return this.line(" */");
  }

  /** The generated source, ending in one newline. */
  toString(): string {
    return this.#lines.join("\n") + "\n";
  }
}

/** `line` trimmed, with any `*\/` broken so it cannot close the comment early. */
function escapeDocLine(line: string): string {
  return line.trim().replaceAll("*/", "*\\/");
}
