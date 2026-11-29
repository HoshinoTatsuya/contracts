import { FINDING_CODE } from '../constants/finding-code.constant';
import { ContractDefinitionError } from '../errors/contract-definition.error';
import type { CompareMode } from '../types/compare-mode.type';
import type { CompareOutcome } from '../types/compare-outcome.type';
import type { ContractSnapshot } from '../types/contract-snapshot.type';
import type { Finding } from '../types/finding.type';
import type { Shape } from '../types/shape.type';
import type { SnapshotDocument } from '../types/snapshot-document.type';
import type { Verdict } from '../types/verdict.type';
import { parseVersion } from '../version/parse-version';
import { sameVersion } from '../version/same-version';
import { checkExamples } from './check-examples';
import { compareShapes } from './compare-shapes';
import { compareWire } from './compare-wire';
import { diffShapes } from './diff-shapes';
import { toVerdict } from './to-verdict';
import { withRootField } from './with-root-field';

/**
 * Comparison of the snapshots of the TWO sides of a contract (ours and the other one, deployed or from
 * its repository). The direction of every contract comes from the roles: what
 * one side writes, the other must accept.
 *
 * - a contract on one side and not on the other is a violation (messages go
 *   nowhere or are read from nowhere); what is legitimate is added to `known`;
 * - different majors are a violation: the reader will reject every message;
 * - a writer version field that is not the one the reader looks for is a violation if the reader
 *   does not accept a payload without a version (`legacyVersion`); if it does, a note;
 *   the writer's version field is compared as part of its shape: a strict reader,
 *   a typed `catchall`, a record root and a field with the same name of another
 *   type are shape violations;
 * - `mirror`: the shapes, wire values and policy (version field,
 *   `legacyVersion`, `extraFields`) must match entirely, roles do not matter;
 *   otherwise `compareShapes` in every direction (with the writer's writer policy)
 *   and `compareWire`;
 * - writer examples are checked by the reader's shape;
 * - `only` is a selection of contracts; a name that neither side has, and
 *   an empty selection, are a `ContractDefinitionError` rejection: "compatible" on an empty
 *   selection proves nothing.
 */
export function compareSnapshots(
  mine: SnapshotDocument,
  peer: SnapshotDocument,
  options: {
    readonly mode?: CompareMode;
    readonly labels?: readonly [string, string];
    readonly only?: readonly string[];
  } = {},
): Verdict {
  const mode = options.mode ?? 'compatible';
  const [here, there] = options.labels ?? ['here', 'on the other side'];
  const violations: Finding[] = [];
  const unproven: Finding[] = [];
  const notes: Finding[] = [];
  const all = [...new Set([...Object.keys(mine.contracts), ...Object.keys(peer.contracts)])];
  if (options.only !== undefined) {
    const only = options.only.map((name) => name.trim()).filter((name) => name !== '');
    if (only.length === 0) {
      throw new ContractDefinitionError('only', '', 'the contract selection is empty: nothing to compare');
    }
    const absent = only.filter((name) => !all.includes(name));
    if (absent.length > 0) {
      throw new ContractDefinitionError(
        'only',
        '',
        `the selection has contracts that exist neither ${here} nor ${there}: ${absent.join(', ')}`,
      );
    }
  }
  const names = all
    .filter((name) => options.only === undefined || options.only.map((item) => item.trim()).includes(name))
    .sort();

  const directed = (outcome: CompareOutcome, direction: string): void => {
    const prefixed = (findings: readonly Finding[]): Finding[] =>
      findings.map((finding) => ({ ...finding, message: `${direction}: ${finding.message}` }));
    violations.push(...prefixed(outcome.violations));
    unproven.push(...prefixed(outcome.unproven));
    notes.push(...prefixed(outcome.notes));
  };
  const whole = (contract: string, code: Finding['code'], message: string): void => {
    violations.push({ contract, code, path: '', message });
  };
  const writes = (snapshot: ContractSnapshot): boolean => snapshot.role !== 'reader';
  const reads = (snapshot: ContractSnapshot): boolean => snapshot.role !== 'writer';
  /**
   * The version field is part of the payload: the writer puts ITS field (`versionField`
   * of its snapshot) with its version, the reader strips ITS field before parsing. The writer
   * shape is compared together with its version field, the reader shape with the field
   * it strips, so a strict reader, a typed `catchall`,
   * a record root and a field with the same name of another type show up as shape
   * violations, not as a note.
   */
  const writerWire = (writer: ContractSnapshot): Shape =>
    writer.versionField === null
      ? writer.shape
      : withRootField(writer.shape, writer.versionField, {
          optional: false,
          shape: { kind: 'enum', values: [writer.version] },
        });
  const readerAccepts = (reader: ContractSnapshot): Shape =>
    reader.versionField === null
      ? reader.shape
      : withRootField(reader.shape, reader.versionField, { optional: true, shape: { kind: 'unknown' } });
  /** Whether the reader will find the version the writer puts. */
  const versionFields = (
    name: string,
    writer: ContractSnapshot,
    reader: ContractSnapshot,
    direction: string,
  ): void => {
    if (writer.versionField === reader.versionField) {
      return;
    }
    const message = `${direction}: the writer version field is ${JSON.stringify(writer.versionField)}, the reader looks for ${JSON.stringify(reader.versionField)}`;
    if (reader.versionField === null) {
      // The version field will reach the reader as an ordinary field: what it does with it is decided by the shape comparison.
      notes.push({
        contract: name,
        code: FINDING_CODE.versionFieldMismatch,
        path: '',
        message: `${message}: the reader does not read the version, the field will reach it as an ordinary field`,
      });
    } else if (reader.legacyVersion === null) {
      whole(name, FINDING_CODE.versionFieldMismatch, `${message}: the reader will not find the version`);
    } else {
      notes.push({
        contract: name,
        code: FINDING_CODE.versionFieldMismatch,
        path: '',
        message: `${message}: the payload will be read as legacyVersion ${reader.legacyVersion}`,
      });
    }
  };
  /** Comparing the writer shape (with its version field) with the reader shape (without its version field). */
  const directedShapes = (
    name: string,
    writer: ContractSnapshot,
    reader: ContractSnapshot,
    direction: string,
  ): void => {
    const outcome = compareShapes(writerWire(writer), readerAccepts(reader), {
      contract: name,
      mode: mode === 'aligned' ? 'aligned' : 'compatible',
      writerExtraFields: writer.extraFields,
    });
    // "The reader does not read the version field" is already said by the version-field-mismatch note.
    const own = (finding: Finding): boolean =>
      !(finding.code === FINDING_CODE.fieldUnread && finding.path === writer.versionField) &&
      !(finding.code === FINDING_CODE.fieldUnsent && finding.path === reader.versionField);
    directed(
      {
        violations: outcome.violations.filter(own),
        unproven: outcome.unproven.filter(own),
        notes: outcome.notes.filter(own),
      },
      direction,
    );
    const examples =
      writer.versionField === null
        ? writer.examples
        : writer.examples.map((example) =>
            typeof example === 'object' && example !== null && !Array.isArray(example)
              ? { ...(example as Record<string, unknown>), [writer.versionField as string]: writer.version }
              : example,
          );
    violations.push(...checkExamples(examples, readerAccepts(reader), { contract: name, direction }));
  };

  for (const name of names) {
    const own = Object.hasOwn(mine.contracts, name) ? mine.contracts[name] : undefined;
    const theirs = Object.hasOwn(peer.contracts, name) ? peer.contracts[name] : undefined;
    if (own === undefined || theirs === undefined) {
      whole(
        name,
        FINDING_CODE.contractMissing,
        own === undefined
          ? `the contract exists ${there}, not ${here}`
          : `the contract exists ${here}, not ${there}`,
      );
      continue;
    }
    const ownVersion = parseVersion(own.version);
    const theirVersion = parseVersion(theirs.version);
    if (ownVersion !== null && theirVersion !== null && ownVersion.major !== theirVersion.major) {
      whole(
        name,
        FINDING_CODE.majorMismatch,
        `major ${here} ${own.version}, ${there} ${theirs.version}: the reader will reject every message`,
      );
      continue;
    }
    if (mode === 'mirror') {
      const policy = (
        label: string,
        mineValue: unknown,
        theirValue: unknown,
        code: Finding['code'] = FINDING_CODE.mirrorDifference,
      ): void => {
        if (mineValue !== theirValue) {
          whole(
            name,
            code,
            `${label} ${here} ${JSON.stringify(mineValue)}, ${there} ${JSON.stringify(theirValue)}`,
          );
        }
      };
      // Versions are compared parsed: `1.2` and `1.2.0` are the same version.
      if (!sameVersion(own.version, theirs.version)) {
        policy('version', own.version, theirs.version);
      }
      policy('version field', own.versionField, theirs.versionField, FINDING_CODE.versionFieldMismatch);
      if (!sameVersion(own.legacyVersion, theirs.legacyVersion)) {
        policy('legacyVersion', own.legacyVersion, theirs.legacyVersion);
      }
      policy('writer policy extraFields', own.extraFields, theirs.extraFields);
      for (const finding of diffShapes(own.shape, theirs.shape, { contract: name, labels: [here, there] })) {
        (finding.code === FINDING_CODE.notProven ? unproven : violations).push(finding);
      }
      directed(
        compareWire(own.wire, theirs.wire, { contract: name, mode, labels: [here, there] }),
        'wire values',
      );
      continue;
    }
    let paired = false;
    if (writes(own) && reads(theirs)) {
      paired = true;
      const direction = `writer ${here} → reader ${there}`;
      versionFields(name, own, theirs, direction);
      directedShapes(name, own, theirs, direction);
    }
    if (writes(theirs) && reads(own)) {
      paired = true;
      const direction = `writer ${there} → reader ${here}`;
      versionFields(name, theirs, own, direction);
      directedShapes(name, theirs, own, direction);
    }
    if (!paired) {
      whole(
        name,
        FINDING_CODE.rolesMismatch,
        `role ${here} "${own.role}", ${there} "${theirs.role}": nobody writes what the other side reads`,
      );
    }
    directed(
      compareWire(own.wire, theirs.wire, { contract: name, mode, labels: [here, there] }),
      'wire values',
    );
  }

  return toVerdict(violations, unproven, notes);
}
