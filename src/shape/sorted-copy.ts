/**
 * A copy of a JSON value with object keys in alphabetical order at all levels; the order of
 * arrays is kept. The basis of a deterministic snapshot: the declaration order
 * of fields in the schema does not affect the snapshot. An `undefined` field and an absent field are
 * one record (as in JSON), so are `-0` and `0`; a cycle is a `TypeError`.
 */
export function sortedCopy(value: unknown, ancestors: readonly object[] = []): unknown {
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  if (ancestors.includes(value)) {
    // A circular structure cannot be written as JSON: a rejection with a clear text, not a stack overflow.
    throw new TypeError('a circular reference: the value cannot be written as JSON');
  }
  const chain = [...ancestors, value];
  if (Array.isArray(value)) {
    return value.map((inner) => sortedCopy(inner, chain));
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, inner]) => inner !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(entries.map(([key, inner]) => [key, sortedCopy(inner, chain)]));
}
