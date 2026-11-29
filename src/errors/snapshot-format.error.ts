/**
 * The document is not a contracts snapshot of this format: not JSON, a foreign `format`
 * field, an unknown shape kind. A rejection, not "an empty snapshot": an empty snapshot
 * would make any comparison green.
 */
export class SnapshotFormatError extends Error {
  public override readonly name = 'SnapshotFormatError';

  public constructor(
    public readonly source: string,
    detail: string,
  ) {
    super(`${source}: not a contracts snapshot: ${detail}`);
  }
}
