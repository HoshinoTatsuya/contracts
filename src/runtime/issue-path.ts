import { describeThrown } from './describe-thrown';

/** A Standard Schema issue path (`['meta', { key: 'httpCode' }]`) as the string `meta.httpCode`. */
export function issuePath(
  path: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined,
): string {
  return (path ?? [])
    .map((segment) => (typeof segment === 'object' && segment !== null ? segment.key : segment))
    .map((segment) => describeThrown(segment))
    .join('.');
}
