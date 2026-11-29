import { stableJson } from '../shape/stable-json';
import type { SnapshotDocument } from '../types/snapshot-document.type';

/** Snapshot equality by content, not by text: the repository formatter does not change it. */
export function snapshotsEqual(a: SnapshotDocument, b: SnapshotDocument): boolean {
  return stableJson(a) === stableJson(b);
}
