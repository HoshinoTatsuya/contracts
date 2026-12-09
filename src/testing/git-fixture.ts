import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { gitEnvironment } from '../sources/git-environment';

/**
 * A temporary git repository for specs: without the global author config, without
 * commit signing and without a password prompt: the same on any machine and in CI. The environment is
 * `gitEnvironment`'s: a suite run from a git hook must not reach the hook's repository through `GIT_DIR`.
 */
export const gitFixture = {
  init(dir: string): void {
    mkdirSync(dir, { recursive: true });
    gitFixture.git(dir, ['init', '-q', '-b', 'main']);
  },
  git(dir: string, args: readonly string[]): string {
    return execFileSync(
      'git',
      [
        '-c',
        'user.name=fixture',
        '-c',
        'user.email=fixture@example.invalid',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd: dir, encoding: 'utf8', env: gitEnvironment(process.env), timeout: 30_000 },
    ).trim();
  },
  /** Write the files and commit; return the full commit hash. */
  commit(dir: string, files: Readonly<Record<string, string>>, message: string): string {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), content);
    }
    gitFixture.git(dir, ['add', '-A']);
    gitFixture.git(dir, ['commit', '-q', '-m', message]);
    return gitFixture.git(dir, ['rev-parse', 'HEAD']);
  },
};
