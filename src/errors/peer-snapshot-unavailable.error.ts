/**
 * The other side's snapshot is not obtained: no file, no revision, the clone failed,
 * a foreign format. This is a check REJECTION: "could not check" and "checked" are
 * different answers, and a skip here would be a green tick for what was not checked.
 */
export class PeerSnapshotUnavailableError extends Error {
  public override readonly name = 'PeerSnapshotUnavailableError';

  public constructor(
    public readonly source: string,
    public readonly reason: string,
  ) {
    super(`the other side's snapshot is not obtained (${source}): ${reason}`);
  }
}
