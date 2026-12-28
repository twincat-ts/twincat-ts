import { type IntegerRange, Preset } from "@twincat-ts/react-ui";

/** The byte-order pattern of each storage width, so every byte position holds a distinct byte. */
const byteOrderPatterns: Readonly<Partial<Record<number, bigint>>> = {
  8: 0x12n,
  16: 0x1234n,
  32: 0x12345678n,
  64: 0x123456789abcdef0n,
};

/** `2^53 + 1`, the smallest positive integer a `Number` cannot hold; it reads back as `…992` after a trip through one. */
const pastSafe = 2n ** 53n + 1n;

/** The menu of an integer row: the bounds, `-1`, `0`, the byte-order pattern and, on 64 bits, `2^53 + 1`, each kept only within the range. */
export function integerPresets(range: IntegerRange): Preset<bigint>[] {
  const presets = [new Preset("Minimum", range.min), new Preset("Maximum", range.max), new Preset("Minus one", -1n)];
  if (range.min !== 0n) {
    presets.push(new Preset("Zero", 0n));
  }

  const pattern = byteOrderPatterns[range.bits];
  if (pattern !== undefined) {
    presets.push(new Preset("Byte order", pattern, `16#${pattern.toString(16).toUpperCase()}`));
  }

  if (range.bits === 64) {
    presets.push(new Preset("2^53 + 1", pastSafe));
  }

  return presets.filter((preset) => range.contains(preset.value));
}
