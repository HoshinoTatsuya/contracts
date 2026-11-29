import { sortedCopy } from './sorted-copy';

/** JSON with keys in alphabetical order: the same value gives the same string. */
export function stableJson(value: unknown, indent?: number): string {
  return JSON.stringify(sortedCopy(value), null, indent);
}
