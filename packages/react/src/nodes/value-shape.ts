import { type ElementDescriptor, type NodeDescriptor, PlcArray } from "@twincat-ts/protocol";

/** `raw` from the wire in the shape of its generated type: arrays with a non-zero lower bound become `PlcArray`s. */
export function fromWire(descriptor: ElementDescriptor, raw: unknown): unknown {
  switch (descriptor.kind) {
    case "leaf":
      return raw;
    case "struct":
      return mapMembers(descriptor.members, raw, fromWire);
    case "array":
      return arrayFromWire(descriptor, raw);
  }
}

/** `value` in the shape the wire carries: `PlcArray`s become nested plain arrays. */
export function toWire(descriptor: ElementDescriptor, value: unknown): unknown {
  switch (descriptor.kind) {
    case "leaf":
      return value;
    case "struct":
      return mapMembers(descriptor.members, value, toWire);
    case "array":
      return arrayToWire(descriptor, value);
  }
}

type ArrayShape = Extract<ElementDescriptor, { kind: "array" }>;
type Convert = (descriptor: ElementDescriptor, value: unknown) => unknown;

function mapMembers(members: readonly NodeDescriptor[], value: unknown, convert: Convert): unknown {
  if (!isRecord(value)) {
    return value;
  }

  const present = members.filter((member) => member.segment in value);
  const entries = present.map((member) => [member.segment, convert(member, value[member.segment])]);
  return Object.fromEntries(entries);
}

function arrayFromWire(descriptor: ArrayShape, raw: unknown): unknown {
  if (!isList(raw)) {
    return raw;
  }

  const { bounds, element } = descriptor;
  const fromElement = (item: unknown): unknown => fromWire(element, item);
  if (bounds.every(({ lower }) => lower === 0)) {
    return mapDepth(raw, bounds.length, fromElement);
  }

  // Multi-dimensional values arrive nested, but `PlcArray` takes them flat in row-major order.
  const flat: readonly unknown[] = raw.flat(bounds.length - 1);
  return new PlcArray(bounds, flat.map(fromElement));
}

function arrayToWire(descriptor: ArrayShape, value: unknown): unknown {
  const toElement = (item: unknown): unknown => toWire(descriptor.element, item);
  if (value instanceof PlcArray) {
    const flat = Array.from(value.entries(), ([, item]) => toElement(item));
    const sizes = value.bounds.map(({ lower, upper }) => upper - lower + 1);
    return nest(flat, sizes);
  }

  if (!isList(value)) {
    return value;
  }

  return mapDepth(value, descriptor.bounds.length, toElement);
}

function mapDepth(list: readonly unknown[], depth: number, convert: (item: unknown) => unknown): unknown[] {
  if (depth <= 1) {
    return list.map(convert);
  }

  return list.map((item) => (isList(item) ? mapDepth(item, depth - 1, convert) : item));
}

function nest(flat: readonly unknown[], sizes: readonly number[]): unknown[] {
  const [outer, ...inner] = sizes;
  if (outer === undefined || inner.length === 0) {
    return [...flat];
  }

  const step = flat.length / outer;
  return Array.from({ length: outer }, (_, row) => nest(flat.slice(row * step, (row + 1) * step), inner));
}

function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof PlcArray);
}
