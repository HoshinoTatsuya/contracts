/**
 * A string pattern in the snapshot is a `/source/flags` literal: the flags (`i`, `m`, `s`,
 * `u`, `v`, `y`) change what the pattern accepts, and without them `/^a$/i` and `/^a$/`
 * would be one record. `g` and `d` do not affect the result of `test` from a zero
 * `lastIndex` and do not go into the record; the flag order is alphabetical.
 */
export function patternLiteral(source: string, flags: string): string {
  return `/${source}/${[...flags]
    .filter((flag) => flag !== 'g' && flag !== 'd')
    .sort()
    .join('')}`;
}
