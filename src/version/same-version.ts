import { compareVersions } from './compare-versions';
import { parseVersion } from './parse-version';

/** Whether it is the same version: parsed ones are compared (`1.2` and `1.2.0` are the same), unparsed ones and `null` as is. */
export function sameVersion(a: string | null, b: string | null): boolean {
  if (a === b) {
    return true;
  }
  const left = parseVersion(a);
  const right = parseVersion(b);
  return left !== null && right !== null && compareVersions(left, right) === 0;
}
