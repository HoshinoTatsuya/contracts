import { FINDING_CODE } from '../constants/finding-code.constant';
import { stableJson } from '../shape/stable-json';
import type { CompareMode } from '../types/compare-mode.type';
import type { CompareOutcome } from '../types/compare-outcome.type';
import type { Finding } from '../types/finding.type';
import type { WireValue } from '../types/wire-value.type';
import { describeWireValue } from '../wire/describe-wire-value';

/**
 * Wire values of two sides (or two versions of one). A diverged
 * value is always a violation: a key under another name is not read, a queue
 * under another name is not consumed. A value that exists on the other side
 * and disappeared here is a violation (the other side uses it); a new value that
 * the other side does not know yet is a note in `compatible` mode, a violation in `aligned`
 * and `mirror`.
 */
export function compareWire(
  mine: Readonly<Record<string, WireValue>>,
  peer: Readonly<Record<string, WireValue>>,
  options: {
    readonly contract: string;
    readonly mode: CompareMode;
    readonly labels?: readonly [string, string];
  },
): CompareOutcome {
  const [here, there] = options.labels ?? ['here', 'on the other side'];
  const violations: Finding[] = [];
  const notes: Finding[] = [];
  const finding = (code: Finding['code'], path: string, message: string): Finding => ({
    contract: options.contract,
    code,
    path: `wire:${path}`,
    message: `wire "${path}": ${message}`,
  });
  for (const path of [...new Set([...Object.keys(mine), ...Object.keys(peer)])].sort()) {
    const own = Object.hasOwn(mine, path) ? mine[path] : undefined;
    const theirs = Object.hasOwn(peer, path) ? peer[path] : undefined;
    if (own !== undefined && theirs !== undefined) {
      if (stableJson(own) !== stableJson(theirs)) {
        violations.push(
          finding(
            FINDING_CODE.wireConstantChanged,
            path,
            `${here} ${describeWireValue(own)}, ${there} ${describeWireValue(theirs)}`,
          ),
        );
      }
    } else if (theirs !== undefined) {
      violations.push(
        finding(
          FINDING_CODE.wireConstantMissing,
          path,
          `exists ${there} (${describeWireValue(theirs)}), not ${here}`,
        ),
      );
    } else if (own !== undefined) {
      const unknown = finding(
        FINDING_CODE.wireConstantUnknown,
        path,
        `exists ${here} (${describeWireValue(own)}), not ${there}`,
      );
      (options.mode === 'compatible' ? notes : violations).push(unknown);
    }
  }
  return { violations, unproven: [], notes };
}
