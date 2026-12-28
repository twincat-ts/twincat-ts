import { generate, type GenerateOptions, type GenerateResult } from "@twincat-ts/codegen";

/** Quiet time after the last write of the `.tmc` before it is read, because a build writes it in several steps. */
export const settleMs = 200;

/** Where a `TypeRefresh` reports; Vite's logger fits. */
export interface RefreshLogger {
  info(message: string, options?: { timestamp?: boolean }): void;
  warn(message: string, options?: { timestamp?: boolean }): void;
  error(message: string, options?: { timestamp?: boolean }): void;
}

/** What a `TypeRefresh` generates and whom it tells. */
export interface TypeRefreshOptions {
  readonly generation: GenerateOptions;
  /** The `.tmc` as messages name it. */
  readonly tmcName: string;
  readonly logger: RefreshLogger;
  /** Called with the reason when a `.tmc` written while the server runs cannot be used. */
  readonly onFailed: (message: string) => void;
  /** Called when a run succeeds after `onFailed`. */
  readonly onRecovered: () => void;
}

/** Keeps the generated files equal to the `.tmc`, one run at a time; a `.tmc` it cannot use leaves the files as they are. */
export class TypeRefresh {
  readonly #options: TypeRefreshOptions;
  /** Warnings of the latest run, so a build repeats none of them. */
  #warnings: ReadonlySet<string> = new Set();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #work: Promise<void> = Promise.resolve();
  #failed = false;

  constructor(options: TypeRefreshOptions) {
    this.#options = options;
  }

  /** Generates once the `.tmc` has been left alone for `settleMs`. */
  schedule(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      void this.#enqueue((message) => {
        this.#failed = true;
        this.#options.onFailed(message);
      });
    }, settleMs);
  }

  /** Generates now, after any run in progress; a failure is only logged, because the files on disk still work. */
  run(): Promise<void> {
    return this.#enqueue(() => undefined);
  }

  /** Drops a scheduled run. */
  cancel(): void {
    clearTimeout(this.#timer);
  }

  #enqueue(onFailed: (message: string) => void): Promise<void> {
    this.#work = this.#work.then(() => this.#generate(onFailed));
    return this.#work;
  }

  async #generate(onFailed: (message: string) => void): Promise<void> {
    const { generation, tmcName, logger } = this.#options;
    let result: GenerateResult;
    try {
      result = await generate(generation);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const message = `Can't generate the PLC types from ${tmcName}, so the last ones stay in use. ${reason}`;
      logger.error(message, { timestamp: true });
      onFailed(message);
      return;
    }

    this.#report(result);
    if (this.#failed) {
      this.#failed = false;
      this.#options.onRecovered();
    }
  }

  #report({ output, written }: GenerateResult): void {
    const { tmcName, logger } = this.#options;
    const warnings = new Set(output.warnings.map((warning) => warning.toString()));
    for (const warning of warnings) {
      if (!this.#warnings.has(warning)) {
        logger.warn(`PLC types: ${warning}`);
      }
    }

    this.#warnings = warnings;
    if (written.length > 0) {
      logger.info(`PLC types updated from ${tmcName}: ${written.join(", ")}.`, { timestamp: true });
    }
  }
}
