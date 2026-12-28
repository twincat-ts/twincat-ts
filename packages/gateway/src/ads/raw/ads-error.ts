/** ADS error codes the gateway tells apart. */
export const AdsErrorCode = {
  /** A handle on an unset `REFERENCE TO` has no target to read. */
  unsetReference: 1796,
  /** The PLC has no symbol at the path. */
  symbolNotFound: 1808,
  /** The notification or handle is already gone. */
  notificationHandleInvalid: 1812,
} as const;

/** A notification that ended because its `REFERENCE TO` lost its target, carrying the code a new open would answer. */
export class LostTargetError extends Error {
  override readonly name = "LostTargetError";
  readonly adsError = { errorCode: AdsErrorCode.unsetReference };

  constructor(path: string) {
    super(`The reference behind "${path}" no longer has a target.`);
  }
}

/** The ADS error code of an ads-client error, or undefined when `error` carries none. */
export function adsErrorCode(error: unknown): number | undefined {
  if (!(error instanceof Error) || !("adsError" in error)) {
    return undefined;
  }

  const { adsError } = error;
  if (typeof adsError !== "object" || adsError === null || !("errorCode" in adsError)) {
    return undefined;
  }

  return typeof adsError.errorCode === "number" ? adsError.errorCode : undefined;
}
