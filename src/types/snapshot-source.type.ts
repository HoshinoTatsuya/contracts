import type { ContractRole } from './contract-role.type';
import type { ContractSnapshot } from './contract-snapshot.type';

/** What a side's snapshot is built from: a `defineContract` contract or one taken from TypeScript. */
export interface SnapshotSource {
  readonly name: string;
  snapshot(role: ContractRole): ContractSnapshot;
}
