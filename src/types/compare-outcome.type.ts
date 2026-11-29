import type { Finding } from './finding.type';

/**
 * The outcome of comparing one pair: violations and "not proven" fail the check,
 * notes do not. "Not proven" is what the shape does not express (`coerce`,
 * `transform`, `refine`…): neither "compatible" nor "incompatible" can be said about it,
 * and a silent "compatible" would be a lie.
 */
export interface CompareOutcome {
  readonly violations: readonly Finding[];
  readonly unproven: readonly Finding[];
  readonly notes: readonly Finding[];
}
