/**
 * Which revision of the other side is deployed: written by THAT side's rollout pipeline
 * (or by ours, about the consumer), read by the compatibility check. The revision is
 * a full commit hash: a branch moves and stops meaning "deployed".
 */
export interface DeployedRecord {
  readonly format: string;
  readonly peer: string;
  readonly ref: string;
  /** The path to the snapshot inside the other side's repository. */
  readonly snapshotPath: string;
}
