import { describeThrown } from './describe-thrown';

/**
 * A value from a payload or an example for an issue text: JSON, and a number
 * as is (JSON would show NaN and infinity as null). Serialization itself
 * throws on a BigInt inside, a cycle, a throwing `toJSON` or getter; then
 * the issue is not replaced by an exception: the text is built by `describeThrown`.
 */
export function shownValue(value: unknown): string {
  if (typeof value === 'number' || typeof value === 'bigint') {
    return String(value);
  }
  try {
    return JSON.stringify(value) ?? describeThrown(value);
  } catch {
    return describeThrown(value);
  }
}
