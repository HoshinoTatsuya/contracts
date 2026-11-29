/**
 * Read observation hooks: where to hang a metric so that a silent loss becomes
 * visible. A hook exception does not break reading: it goes out as a process
 * warning (`process.emitWarning`), and parsing continues.
 */
export interface ContractObserver {
  /**
   * The payload brought fields the reader contract does not know (`meta.extra`,
   * `items[].x`). Array indexes collapse into `[]`, repeats are removed, there are no more
   * than `CONTRACT_FORMAT.MAX_UNKNOWN_PATHS` paths, fit for a metric label;
   * `omitted` is how many paths did not make it.
   */
  readonly unknownFields?: (event: {
    readonly contract: string;
    readonly version: string;
    readonly paths: readonly string[];
    readonly omitted: number;
  }) => void;
  /** The writer is on a newer minor than the reader: some fields may be dropped. */
  readonly newerVersion?: (event: {
    readonly contract: string;
    readonly version: string;
    readonly readerVersion: string;
  }) => void;
  /** A payload without a version field is accepted as `legacyVersion` (a writer from before the version was introduced). */
  readonly legacyPayload?: (event: { readonly contract: string; readonly assumedVersion: string }) => void;
}
