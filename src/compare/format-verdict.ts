import type { Verdict } from '../types/verdict.type';
import { findingKey } from './finding-key';

/** The verdict as text for the CLI report and the gate message: violations, "not proven", then notes. */
export function formatVerdict(verdict: Verdict, title = 'contracts'): string {
  const counts = [
    verdict.violations.length > 0 ? `${verdict.violations.length} VIOLATION(S)` : '',
    verdict.unproven.length > 0 ? `${verdict.unproven.length} NOT PROVEN` : '',
    `${verdict.notes.length} note(s)`,
  ].filter((part) => part !== '');
  const lines = [
    verdict.ok ? `${title}: compatible (${verdict.notes.length} note(s))` : `${title}: ${counts.join(', ')}`,
  ];
  for (const finding of verdict.violations) {
    lines.push(`  ✗ [${findingKey(finding)}] ${finding.message}`);
  }
  for (const finding of verdict.unproven) {
    lines.push(`  ? [${findingKey(finding)}] ${finding.message}`);
  }
  for (const finding of verdict.notes) {
    lines.push(`  · [${findingKey(finding)}] ${finding.message}`);
  }
  return lines.join('\n');
}
