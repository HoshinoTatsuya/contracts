import type { Finding } from '../types/finding.type';
import type { KnownOutcome } from '../types/known-outcome.type';
import type { Verdict } from '../types/verdict.type';
import { findingKey } from './finding-key';

/**
 * Known divergences are addressed (`findingKey`) and come with a reason. An entry may
 * address a violation, a "not proven" or a note: an allowed finding leaves
 * the verdict. An entry that no finding corresponds to is
 * stale (otherwise the allowance would outlive the fix and cover the next
 * divergence at the same address); an entry with a reason shorter than `minReasonLength`
 * is unexplained.
 */
export function applyKnown(
  verdict: Verdict,
  known: Readonly<Record<string, string>>,
  minReasonLength = 30,
): KnownOutcome {
  const all = [...verdict.violations, ...verdict.unproven, ...verdict.notes];
  const keys = new Set(all.map(findingKey));
  const open = (findings: readonly Finding[]): Finding[] =>
    findings.filter((finding) => !Object.hasOwn(known, findingKey(finding)));
  const violations = open(verdict.violations);
  const unproven = open(verdict.unproven);
  return {
    verdict: {
      ok: violations.length === 0 && unproven.length === 0,
      violations,
      unproven,
      notes: open(verdict.notes),
    },
    stale: Object.keys(known)
      .filter((key) => !keys.has(key))
      .sort(),
    unexplained: Object.entries(known)
      .filter(([, reason]) => typeof reason !== 'string' || reason.trim().length < minReasonLength)
      .map(([key]) => key)
      .sort(),
  };
}
