import { resolve } from 'node:path';

import { SnapshotFormatError } from '../errors/snapshot-format.error';
import { parseSnapshot } from '../snapshot/parse-snapshot';
import { serializeSnapshot } from '../snapshot/serialize-snapshot';
import type { SnapshotDocument } from '../types/snapshot-document.type';

/**
 * Our side's snapshot from a project module: the `snapshot` or `default` export is
 * a `createSnapshot` document or a function without arguments returning it.
 * The module is loaded with `require` (built JS; `.ts` by the means of Node 24).
 * The document goes through the same format check as the other side's snapshot.
 */
export function loadSnapshotModule(file: string, cwd: string): SnapshotDocument {
  const path = resolve(cwd, file);
  const loaded = require(path) as { snapshot?: unknown; default?: unknown };
  const exported = loaded.snapshot ?? loaded.default;
  const value: unknown = typeof exported === 'function' ? (exported as () => unknown)() : exported;
  if (typeof value !== 'object' || value === null) {
    throw new SnapshotFormatError(
      path,
      'the module exports neither snapshot nor default (a snapshot or a function returning it)',
    );
  }
  return parseSnapshot(serializeSnapshot(value as SnapshotDocument), path);
}
