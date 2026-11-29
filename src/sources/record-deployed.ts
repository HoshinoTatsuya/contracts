import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { CONTRACT_FORMAT } from '../constants/contract-format.constant';
import { ContractDefinitionError } from '../errors/contract-definition.error';
import { stableJson } from '../shape/stable-json';
import type { DeployedRecord } from '../types/deployed-record.type';

/**
 * Record which revision of the other side is deployed (a rollout pipeline step).
 * The revision is a full hash: a branch name moves, and the record would stop meaning
 * "deployed" the moment something is merged into the branch.
 */
export function recordDeployed(
  file: string,
  record: { readonly peer: string; readonly ref: string; readonly snapshotPath: string },
): DeployedRecord {
  const ref = typeof record.ref === 'string' ? record.ref.toLowerCase() : record.ref;
  if (typeof ref !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(ref)) {
    throw new ContractDefinitionError(
      record.peer,
      'ref',
      `revision ${JSON.stringify(record.ref)} is not a full commit hash`,
    );
  }
  if (record.snapshotPath === '' || record.peer === '') {
    throw new ContractDefinitionError(record.peer, '', 'empty peer or snapshotPath');
  }
  const document: DeployedRecord = { format: CONTRACT_FORMAT.DEPLOYED, ...record, ref };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${stableJson(document, 2)}\n`);
  return document;
}
