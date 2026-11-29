import { CONTRACT_FORMAT } from '../constants/contract-format.constant';
import { SnapshotFormatError } from '../errors/snapshot-format.error';
import { formatGeneration } from '../format/format-generation';
import { setOwn } from '../shape/set-own';
import type { ContractSnapshot } from '../types/contract-snapshot.type';
import type { SnapshotDocument } from '../types/snapshot-document.type';
import { parseVersion } from '../version/parse-version';
import { assertShape } from './assert-shape';
import { assertWireValue } from './assert-wire-value';

/**
 * Snapshot text → a document, with a check of the whole format: the `format` field, roles,
 * versions, shapes, wire values. Text formatting (indentation, key order,
 * line breaks added by the repository formatter) does not affect the result.
 */
export function parseSnapshot(text: string, source: string): SnapshotDocument {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new SnapshotFormatError(
      source,
      `not JSON (${error instanceof Error ? error.message : String(error)})`,
    );
  }
  const document = raw as { format?: unknown; contracts?: unknown } | null;
  const generation = formatGeneration(
    (document as { format?: unknown } | null)?.format,
    CONTRACT_FORMAT.SNAPSHOT,
  );
  if (
    typeof document !== 'object' ||
    document === null ||
    generation !== formatGeneration(CONTRACT_FORMAT.SNAPSHOT, CONTRACT_FORMAT.SNAPSHOT)
  ) {
    const format = (document as { format?: unknown } | null)?.format;
    throw new SnapshotFormatError(
      source,
      typeof document !== 'object' || document === null || Array.isArray(document)
        ? `the document is not an object but ${Array.isArray(document) ? 'an array' : document === null ? 'null' : typeof document}`
        : generation === 1
          ? "a snapshot of format /1 (library before 0.2.0): it did not tell z.unknown() from lost semantics (coerce, transform) and did not carry the writer policy; rebuild this side's snapshot with library 0.2.0 or newer"
          : `format field ${JSON.stringify(format)}, expected ${JSON.stringify(CONTRACT_FORMAT.SNAPSHOT)}`,
    );
  }
  if (
    typeof document.contracts !== 'object' ||
    document.contracts === null ||
    Array.isArray(document.contracts)
  ) {
    throw new SnapshotFormatError(source, 'no contracts dictionary');
  }
  const contracts: Record<string, ContractSnapshot> = {};
  for (const [name, value] of Object.entries(document.contracts as Record<string, unknown>)) {
    const entry = value as Partial<Record<keyof ContractSnapshot, unknown>> | null;
    const fail = (detail: string): never => {
      throw new SnapshotFormatError(source, `contract ${name}: ${detail}`);
    };
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      return fail('the entry is not an object');
    }
    const known = [
      'role',
      'version',
      'versionField',
      'legacyVersion',
      'extraFields',
      'shape',
      'wire',
      'examples',
    ];
    const extra = Object.keys(entry).filter((key) => !known.includes(key));
    if (extra.length > 0) {
      fail(`unfamiliar entry keys: ${extra.join(', ')}`);
    }
    if (entry.role !== 'writer' && entry.role !== 'reader' && entry.role !== 'both') {
      fail(`unknown role ${JSON.stringify(entry.role)}`);
    }
    if (parseVersion(entry.version) === null) {
      fail(`version is not parsed: ${JSON.stringify(entry.version)}`);
    }
    if (entry.versionField !== null && typeof entry.versionField !== 'string') {
      fail('versionField is neither a string nor null');
    }
    if (entry.legacyVersion !== null && parseVersion(entry.legacyVersion) === null) {
      fail(`legacyVersion is neither a version nor null: ${JSON.stringify(entry.legacyVersion)}`);
    }
    if (
      entry.extraFields !== 'refused' &&
      entry.extraFields !== 'kept' &&
      entry.extraFields !== 'unchecked'
    ) {
      fail(`unknown writer policy extraFields ${JSON.stringify(entry.extraFields)}`);
    }
    assertShape(entry.shape, `${source}: contract ${name}`, '');
    if (typeof entry.wire !== 'object' || entry.wire === null || Array.isArray(entry.wire)) {
      fail('wire is not a dictionary');
    }
    for (const [path, wire] of Object.entries(entry.wire as Record<string, unknown>)) {
      assertWireValue(wire, (detail) => fail(`wire ${path}: ${detail}`));
    }
    if (!Array.isArray(entry.examples)) {
      fail('examples is not an array');
    }
    setOwn(contracts, name, entry as unknown as ContractSnapshot);
  }
  return { format: CONTRACT_FORMAT.SNAPSHOT, contracts };
}
