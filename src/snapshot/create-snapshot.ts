import { CONTRACT_FORMAT } from '../constants/contract-format.constant';
import { ContractDefinitionError } from '../errors/contract-definition.error';
import { describeThrown } from '../runtime/describe-thrown';
import { setOwn } from '../shape/set-own';
import type { ContractRole } from '../types/contract-role.type';
import type { ContractSnapshot } from '../types/contract-snapshot.type';
import type { SnapshotDocument } from '../types/snapshot-document.type';
import type { SnapshotSource } from '../types/snapshot-source.type';
import { parseSnapshot } from './parse-snapshot';
import { serializeSnapshot } from './serialize-snapshot';

/**
 * A side's snapshot: which contracts it writes, which it reads, which it does
 * both with. The role is a property of the SIDE, not of the contract: the copies of one contract on
 * two sides are identical, while their roles are opposite.
 */
export function createSnapshot(roles: {
  readonly writes?: readonly SnapshotSource[];
  readonly reads?: readonly SnapshotSource[];
  readonly both?: readonly SnapshotSource[];
}): SnapshotDocument {
  const contracts: Record<string, ContractSnapshot> = {};
  const add = (sources: readonly SnapshotSource[] | undefined, role: ContractRole): void => {
    for (const source of sources ?? []) {
      if (typeof source.name !== 'string' || source.name.trim() === '') {
        throw new ContractDefinitionError(
          'snapshot',
          '',
          `the contract name is empty or not a string: ${JSON.stringify(source.name)}`,
        );
      }
      if (Object.hasOwn(contracts, source.name)) {
        throw new ContractDefinitionError(source.name, '', 'the contract is listed in the snapshot twice');
      }
      let entry: ContractSnapshot;
      try {
        entry = source.snapshot(role);
        // The entry is checked by the same parsing as the other side's snapshot: the error comes here and with the name, not when the file is written.
        parseSnapshot(
          serializeSnapshot({ format: CONTRACT_FORMAT.SNAPSHOT, contracts: { [source.name]: entry } }),
          source.name,
        );
      } catch (error) {
        if (error instanceof ContractDefinitionError) {
          throw error;
        }
        throw new ContractDefinitionError(
          source.name,
          '',
          `the snapshot entry (role ${role}) is not assembled: ${describeThrown(error, 'message')}`,
        );
      }
      setOwn(contracts, source.name, entry);
    }
  };
  add(roles.writes, 'writer');
  add(roles.reads, 'reader');
  add(roles.both, 'both');
  return { format: CONTRACT_FORMAT.SNAPSHOT, contracts };
}
