import type { Verdict } from './verdict.type';

/**
 * The verdict after known divergences: `verdict` is without the allowed violations,
 * `stale` are entries that no violation corresponds to any more (stale, to be
 * removed), `unexplained` are entries without a clear reason.
 */
export interface KnownOutcome {
  readonly verdict: Verdict;
  readonly stale: readonly string[];
  readonly unexplained: readonly string[];
}
