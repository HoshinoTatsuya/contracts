import { existsSync, readFileSync } from 'node:fs';

import { CONTRACT_FORMAT } from '../constants/contract-format.constant';
import { PeerSnapshotUnavailableError } from '../errors/peer-snapshot-unavailable.error';
import { formatGeneration } from '../format/format-generation';
import type { DeployedRecord } from '../types/deployed-record.type';

/** A deployed revision record; no file, a foreign format, a revision that is not a hash is a rejection. */
export function readDeployedRecord(file: string): DeployedRecord {
  if (!existsSync(file)) {
    throw new PeerSnapshotUnavailableError(`deployed:${file}`, 'no deployed revision record');
  }
  let record: Partial<DeployedRecord>;
  try {
    record = JSON.parse(readFileSync(file, 'utf8')) as Partial<DeployedRecord>;
  } catch (error) {
    throw new PeerSnapshotUnavailableError(
      `deployed:${file}`,
      `not JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (
    formatGeneration(record.format, CONTRACT_FORMAT.DEPLOYED) !==
    formatGeneration(CONTRACT_FORMAT.DEPLOYED, CONTRACT_FORMAT.DEPLOYED)
  ) {
    throw new PeerSnapshotUnavailableError(
      `deployed:${file}`,
      `format field ${JSON.stringify(record.format)}, expected ${CONTRACT_FORMAT.DEPLOYED}`,
    );
  }
  // An uppercase hash is the same commit: git compares it case-insensitively.
  if (typeof record.ref === 'string') {
    record = { ...record, ref: record.ref.toLowerCase() };
  }
  if (typeof record.ref !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(record.ref)) {
    throw new PeerSnapshotUnavailableError(
      `deployed:${file}`,
      `revision ${JSON.stringify(record.ref)} is not a full commit hash`,
    );
  }
  if (
    typeof record.snapshotPath !== 'string' ||
    record.snapshotPath === '' ||
    typeof record.peer !== 'string'
  ) {
    throw new PeerSnapshotUnavailableError(`deployed:${file}`, 'no snapshotPath or peer');
  }
  return record as DeployedRecord;
}
