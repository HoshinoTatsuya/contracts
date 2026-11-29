/**
 * The value survives JSON without losses: after `JSON.stringify`/`JSON.parse`
 * the result is the same. `Date` (travels as a string), `undefined` in an array (travels as
 * `null`), `NaN` and infinity (travel as `null`), `bigint` (stringify
 * refuses), a function, a cycle, a class instance do not survive. An object field
 * with the value `undefined` disappears: that is the absence of the field, not a loss.
 */
export function survivesJson(value: unknown): boolean {
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    return false;
  }
  if (text === undefined) {
    return false;
  }
  const same = (before: unknown, after: unknown): boolean => {
    if (before === after) {
      return true;
    }
    if (Array.isArray(before)) {
      return (
        Array.isArray(after) &&
        before.length === after.length &&
        before.every((item, index) => same(item, after[index]))
      );
    }
    if (typeof before !== 'object' || before === null || typeof after !== 'object' || after === null) {
      return false;
    }
    const prototype = Object.getPrototypeOf(before) as unknown;
    if ((prototype !== Object.prototype && prototype !== null) || Array.isArray(after)) {
      return false;
    }
    const kept = Object.keys(before).filter((key) => (before as Record<string, unknown>)[key] !== undefined);
    const arrived = Object.keys(after);
    return (
      kept.length === arrived.length &&
      kept.every(
        (key) =>
          Object.hasOwn(after, key) &&
          same((before as Record<string, unknown>)[key], (after as Record<string, unknown>)[key]),
      )
    );
  };
  return same(value, JSON.parse(text) as unknown);
}
