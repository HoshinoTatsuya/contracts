import { FINDING_CODE } from '../constants/finding-code.constant';
import { shapeKey } from '../shape/shape-key';
import { stableJson } from '../shape/stable-json';
import type { CompareOutcome } from '../types/compare-outcome.type';
import type { Finding } from '../types/finding.type';
import type { SnapshotDocument } from '../types/snapshot-document.type';
import type { Verdict } from '../types/verdict.type';
import { compareVersions } from '../version/compare-versions';
import { parseVersion } from '../version/parse-version';
import { sameVersion } from '../version/same-version';
import { checkExamples } from './check-examples';
import { compareShapes } from './compare-shapes';
import { compareWire } from './compare-wire';
import { toVerdict } from './to-verdict';

/**
 * A change of OUR OWN contract relative to the previous snapshot (committed,
 * from the default branch, deployed): the other side still runs the previous
 * version, so what would break it is checked.
 *
 * - the side writes: the new writer shape (with the new writer policy) against
 *   the previous reader shape: a removed field, a new required one, a changed
 *   type, a new wire string, fields outside the shape on the wire;
 * - the side reads: the previous writer shape against the new reader shape:
 *   a new required field, a narrowed string set, strictness towards unknown
 *   fields, a removed `legacyVersion` (previous writers without a version);
 * - `both`: both directions.
 *
 * An opaque node that is the same in both versions at the same path is a note,
 * not "not proven": the shape around it did not change (the snapshot does not see a change of the function
 * itself; the note says so).
 *
 * The major is bumped: the shape check is not done, the incompatibility is declared, and
 * a reader of the previous major will reject the message loudly (a note about it
 * remains). The shape, wire values or policy changed while the version stayed the
 * same (the parsed version is compared: `1.2` and `1.2.0` are the same): a violation:
 * at runtime the change would be indistinguishable. A removed contract and a disappeared
 * wire value are violations.
 */
export function checkEvolution(previous: SnapshotDocument, next: SnapshotDocument): Verdict {
  const violations: Finding[] = [];
  const unproven: Finding[] = [];
  const notes: Finding[] = [];
  const directed = (outcome: CompareOutcome, direction: string): void => {
    const prefixed = (findings: readonly Finding[]): Finding[] =>
      findings.map((finding) => ({ ...finding, message: `${direction}: ${finding.message}` }));
    violations.push(...prefixed(outcome.violations));
    unproven.push(...prefixed(outcome.unproven));
    notes.push(...prefixed(outcome.notes));
  };

  for (const name of [
    ...new Set([...Object.keys(previous.contracts), ...Object.keys(next.contracts)]),
  ].sort()) {
    const before = Object.hasOwn(previous.contracts, name) ? previous.contracts[name] : undefined;
    const after = Object.hasOwn(next.contracts, name) ? next.contracts[name] : undefined;
    if (before === undefined) {
      notes.push({ contract: name, code: FINDING_CODE.contractMissing, path: '', message: 'new contract' });
      continue;
    }
    if (after === undefined) {
      violations.push({
        contract: name,
        code: FINDING_CODE.contractMissing,
        path: '',
        message: 'the contract is removed, but the other side may still be on the previous version',
      });
      continue;
    }
    const oldVersion = parseVersion(before.version);
    const newVersion = parseVersion(after.version);
    if (oldVersion !== null && newVersion !== null && compareVersions(newVersion, oldVersion) < 0) {
      violations.push({
        contract: name,
        code: FINDING_CODE.versionDecreased,
        path: '',
        message: `the version went down: ${before.version} → ${after.version}`,
      });
    }
    // The reason text of an opaque node is not part of the comparison: a wording is not a contract change.
    const changed =
      shapeKey(before.shape) !== shapeKey(after.shape) ||
      stableJson(before.wire) !== stableJson(after.wire) ||
      before.versionField !== after.versionField ||
      before.extraFields !== after.extraFields ||
      !sameVersion(before.legacyVersion, after.legacyVersion);
    if (changed && sameVersion(before.version, after.version)) {
      violations.push({
        contract: name,
        code: FINDING_CODE.versionNotBumped,
        path: '',
        message: `the shape, wire values or policy changed, but the version is the same (${before.version} → ${after.version})`,
      });
    }
    if (oldVersion !== null && newVersion !== null && newVersion.major !== oldVersion.major) {
      notes.push({
        contract: name,
        code: FINDING_CODE.majorMismatch,
        path: '',
        message: `the major is bumped ${before.version} → ${after.version}: readers of the previous major will reject the messages`,
      });
      continue;
    }
    if (before.versionField !== after.versionField) {
      violations.push({
        contract: name,
        code: FINDING_CODE.versionFieldMismatch,
        path: '',
        message: `the version field changed without a major: ${JSON.stringify(before.versionField)} → ${JSON.stringify(after.versionField)}`,
      });
    }
    if (after.role !== 'reader') {
      const direction = 'writer in the new version → reader in the previous one';
      directed(
        compareShapes(after.shape, before.shape, {
          contract: name,
          mode: 'compatible',
          writerExtraFields: after.extraFields,
          sameSource: true,
        }),
        direction,
      );
      violations.push(...checkExamples(after.examples, before.shape, { contract: name, direction }));
    }
    if (after.role !== 'writer') {
      const direction = 'writer in the previous version → reader in the new one';
      if (before.legacyVersion !== null && after.legacyVersion === null && after.versionField !== null) {
        violations.push({
          contract: name,
          code: FINDING_CODE.versionFieldMismatch,
          path: '',
          message: `${direction}: legacyVersion ${before.legacyVersion} is removed; a payload without a version from previous writers will be rejected`,
        });
      }
      directed(
        compareShapes(before.shape, after.shape, {
          contract: name,
          mode: 'compatible',
          writerExtraFields: before.extraFields,
          sameSource: true,
        }),
        direction,
      );
      violations.push(...checkExamples(before.examples, after.shape, { contract: name, direction }));
    }
    directed(
      compareWire(after.wire, before.wire, {
        contract: name,
        mode: 'compatible',
        labels: ['in the new version', 'in the previous one'],
      }),
      'wire values',
    );
  }

  return toVerdict(violations, unproven, notes);
}
