import { spawnSync } from 'node:child_process';

import { PeerSnapshotUnavailableError } from '../errors/peer-snapshot-unavailable.error';
import { gitEnvironment } from './git-environment';

/**
 * A git call without a shell and without interaction (`gitEnvironment`) and with a time
 * ceiling. Any
 * non-zero code is a `PeerSnapshotUnavailableError` with the git text.
 */
export function runGit(
  args: readonly string[],
  options: { readonly cwd?: string; readonly source: string; readonly timeoutMs?: number },
): Buffer {
  const run = spawnSync('git', [...args], {
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
    env: gitEnvironment(process.env),
    timeout: options.timeoutMs ?? 120_000,
    maxBuffer: 512 * 1024 * 1024,
  });
  if (run.error !== undefined) {
    throw new PeerSnapshotUnavailableError(options.source, `git ${args.join(' ')}: ${run.error.message}`);
  }
  if (run.status !== 0) {
    throw new PeerSnapshotUnavailableError(
      options.source,
      `git ${args.join(' ')} exited with code ${String(run.status ?? run.signal)}: ${run.stderr.toString('utf8').trim()}`,
    );
  }
  return run.stdout;
}
