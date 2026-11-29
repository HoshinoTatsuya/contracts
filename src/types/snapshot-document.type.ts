import type { ContractSnapshot } from './contract-snapshot.type';

/** The contracts snapshot of one side: what is committed to its repository. */
export interface SnapshotDocument {
  readonly format: string;
  readonly contracts: Readonly<Record<string, ContractSnapshot>>;
}
