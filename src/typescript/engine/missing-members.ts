/**
 * What a compiler object lacks: the name in the object or its prototype (in TS 7
 * methods may be prototype getters), a value of the required kind. The rejection names
 * every missing name with its owner, `Checker.getTypeAtLocation`, not
 * "something is wrong".
 */
export function missingMembers(
  owner: unknown,
  label: string,
  names: readonly string[],
  kind: 'function' | 'number' | 'object' | 'present',
): string[] {
  const holder =
    (typeof owner === 'object' || typeof owner === 'function') && owner !== null ? owner : undefined;
  return names
    .filter((name) => {
      if (holder === undefined || !(name in holder)) {
        return true;
      }
      if (kind === 'present') {
        return false;
      }
      const value: unknown = (holder as Record<string, unknown>)[name];
      return kind === 'object' ? typeof value !== 'object' || value === null : typeof value !== kind;
    })
    .map((name) => `${label}.${name}`);
}
