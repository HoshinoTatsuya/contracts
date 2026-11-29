import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import type { PeerSource } from '../types/peer-source.type';

/**
 * Relative source paths are from `base` (the CLI working directory, the gate `root`),
 * not from the process directory: jest in a monorepo runs from
 * the workspace root, and `../reader` would point past. A deployed revision
 * repository that is not on disk is a URL, it is not touched;
 * a `clone:` URL is not either.
 */
export function resolvePeerSource(source: PeerSource, base: string): PeerSource {
  switch (source.kind) {
    case 'file':
      return { ...source, path: resolve(base, source.path) };
    case 'git':
      return { ...source, repo: resolve(base, source.repo) };
    case 'deployed':
      return {
        ...source,
        record: resolve(base, source.record),
        repo: existsSync(resolve(base, source.repo)) ? resolve(base, source.repo) : source.repo,
      };
    case 'clone':
      return source;
  }
}
