import { stableJson } from './stable-json';

/**
 * A shape key for the "are they the same" comparison: the canonical record without the reason
 * texts of opaque nodes (`reason`). A reason is an explanation for humans: its
 * wording changes between versions of the library and of zod (`stringbool` in zod/v4 3.25
 * and in 4.x), while acceptance does not change; otherwise a text edit would give
 * "the shape changed, but the version is the same" and a false "not proven".
 */
export function shapeKey(shape: unknown): string {
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(strip);
    }
    if (typeof value !== 'object' || value === null) {
      return value;
    }
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(record)
        .filter(([key]) => !(key === 'reason' && record.kind === 'opaque'))
        .map(([key, inner]) => [key, strip(inner)]),
    );
  };
  return stableJson(strip(shape));
}
