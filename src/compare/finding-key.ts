import type { Finding } from '../types/finding.type';

/**
 * A stable finding address for the list of known divergences: contract, code and
 * path, without the text: the text can be refined without touching the list.
 */
export function findingKey(finding: Finding): string {
  return `${finding.contract} ${finding.code} ${finding.path === '' ? '(root)' : finding.path}`;
}
