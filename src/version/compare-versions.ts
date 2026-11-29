import type { ParsedVersion } from '../types/parsed-version.type';

/** Version order: negative means `a` comes before `b`. */
export function compareVersions(a: ParsedVersion, b: ParsedVersion): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}
