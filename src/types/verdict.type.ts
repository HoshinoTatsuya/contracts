import type { Finding } from './finding.type';

/**
 * The check verdict. `ok` means neither violations nor "not proven". `unproven` is
 * compatibility that the snapshot can neither prove nor disprove
 * (`coerce`, `transform`, `refine` of the reader…): red until it is added to the
 * known divergences with a reason. Notes (`notes`) do not spoil the verdict:
 * they are what will arrive but be silently lost or unused.
 */
export interface Verdict {
  readonly ok: boolean;
  readonly violations: readonly Finding[];
  readonly unproven: readonly Finding[];
  readonly notes: readonly Finding[];
}
