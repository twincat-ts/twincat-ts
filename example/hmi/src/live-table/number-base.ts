/** How the table's Live Value column shows numbers. */
export const NumberBase = {
  decimal: "decimal",
  hex: "hex",
} as const;

/** One of the `NumberBase` values. */
export type NumberBase = (typeof NumberBase)[keyof typeof NumberBase];
