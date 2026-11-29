import type { CompareMode } from './compare-mode.type';
import type { PeerSource } from './peer-source.type';
import type { RuntimeReader } from './runtime-reader.type';
import type { SnapshotDocument } from './snapshot-document.type';
import type { SnapshotFormatter } from './snapshot-formatter.type';

/** The contracts gate options for jest. */
export interface ContractsGateOptions {
  /** The `describe` title ("contracts" by default). */
  readonly title?: string;
  /** The repository root: `committed` and the formatter run are counted from it. */
  readonly root: string;
  /** Our side's snapshot built from the code (`createSnapshot`). */
  readonly snapshot: () => SnapshotDocument;
  /** The committed snapshot (a path from the root). `CONTRACTS_UPDATE=1` rewrites it. */
  readonly committed: string;
  readonly formatter?: SnapshotFormatter;
  /** The lower bound of the number of contracts in the snapshot: "matched" on an empty snapshot proves nothing. */
  readonly minContracts: number;
  /** The previous snapshot of our side (the default branch, the deployed revision): the change check. */
  readonly previous?: { readonly source: PeerSource; readonly known?: Readonly<Record<string, string>> };
  /** Other sides: where the snapshot comes from, the mode, known divergences with a reason. */
  readonly peers?: ReadonlyArray<{
    readonly name: string;
    readonly source: PeerSource;
    readonly mode?: CompareMode;
    readonly known?: Readonly<Record<string, string>>;
    readonly only?: readonly string[];
  }>;
  /**
   * Our own contracts at runtime: the other side's writer examples are parsed by
   * the REAL reader schema, with the `refine`s that the snapshot does not have.
   */
  readonly runtime?: readonly RuntimeReader[];
  /** The minimum length of a known divergence reason (30 by default). */
  readonly minReasonLength?: number;
}
