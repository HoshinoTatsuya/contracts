import { stableJson } from '../shape/stable-json';
import type { SnapshotDocument } from '../types/snapshot-document.type';

/**
 * The snapshot text: keys in alphabetical order, indentation 2, a line break at the end.
 * The same contract gives byte-for-byte the same text.
 */
export function serializeSnapshot(document: SnapshotDocument): string {
  return `${stableJson(document, 2)}\n`;
}
