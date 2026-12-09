import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { defineContract } from '../runtime/define-contract';
import { createSnapshot } from '../snapshot/create-snapshot';
import { serializeSnapshot } from '../snapshot/serialize-snapshot';
import { gitFixture } from '../testing/git-fixture';
import { exportTree } from './export-tree';
import { loadPeerSnapshot } from './load-peer-snapshot';

/**
 * The library called from a git hook of a WORKTREE (a pre-push gate): git exports
 * `GIT_DIR=<repo>/.git/worktrees/<name>` to the hook, and the library's git calls inherit it.
 * Seen in use: every `git push` from a worktree turned the developer's repository bare
 * (`git init` of a `clone` source re-initialised it), and a `git` source read the hook's
 * repository instead of the one it names (`GIT_DIR` wins over `git -C`).
 *
 * The developer's repository and the peer keep DIFFERENT snapshots at the same path and branch,
 * so reading the wrong one is a wrong version, not a failure.
 */
const SNAPSHOT = 'contracts.snapshot.json';
const snapshotOf = (version: string): string =>
  serializeSnapshot(
    createSnapshot({
      writes: [defineContract({ name: 'c', version, schema: z.object({ a: z.string() }) })],
    }),
  );

let root = '';
let developer = '';
let hookGitDir = '';
let peer = '';
let peerUrl = '';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'contracts-hook-env-'));
  developer = join(root, 'developer');
  gitFixture.init(developer);
  gitFixture.commit(developer, { [SNAPSHOT]: snapshotOf('9.9.9') }, 'the developer side');
  const worktree = join(root, 'developer-worktree');
  gitFixture.git(developer, ['worktree', 'add', '-q', '-b', 'feature', worktree]);
  hookGitDir = gitFixture.git(worktree, ['rev-parse', '--absolute-git-dir']);

  peer = join(root, 'peer');
  gitFixture.init(peer);
  gitFixture.commit(peer, { [SNAPSHOT]: snapshotOf('1.0.0') }, 'the peer side');
  const bare = join(root, 'peer.git');
  gitFixture.git(root, ['clone', '-q', '--bare', peer, bare]);
  peerUrl = `file://${bare}`;
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** As inside the hook: `GIT_DIR` of the worktree in the process environment, restored afterwards. */
const asInHook = <T>(action: () => T): T => {
  const saved = process.env.GIT_DIR;
  process.env.GIT_DIR = hookGitDir;
  try {
    return action();
  } finally {
    if (saved === undefined) {
      delete process.env.GIT_DIR;
    } else {
      process.env.GIT_DIR = saved;
    }
  }
};

/** Read from the files, not through git discovery: the answer cannot depend on the environment. */
const developerRepository = (): { readonly bare: string; readonly fetchedIntoWorktree: boolean } => ({
  bare: gitFixture.git(root, ['config', '--file', join(developer, '.git', 'config'), '--get', 'core.bare']),
  fetchedIntoWorktree: existsSync(join(hookGitDir, 'FETCH_HEAD')),
});

describe('called from a git hook of a worktree (GIT_DIR inherited)', () => {
  it('the hook GIT_DIR is a worktree git directory of the developer repository', () => {
    expect(hookGitDir).toContain(join('.git', 'worktrees'));
    expect(existsSync(join(hookGitDir, 'commondir'))).toBe(true);
    expect(developerRepository()).toEqual({ bare: 'false', fetchedIntoWorktree: false });
  });

  it('clone source: the peer snapshot; the developer repository stays non-bare and untouched', () => {
    const document = asInHook(() =>
      loadPeerSnapshot({ kind: 'clone', url: peerUrl, ref: 'main', path: SNAPSHOT }, { timeoutMs: 30_000 }),
    );

    expect(developerRepository()).toEqual({ bare: 'false', fetchedIntoWorktree: false });
    expect(document.contracts.c?.version).toBe('1.0.0');
  });

  it('git source: the snapshot of the named repository, not of the repository GIT_DIR points to', () => {
    const document = asInHook(() =>
      loadPeerSnapshot({ kind: 'git', repo: peer, ref: 'main', path: SNAPSHOT }, { timeoutMs: 30_000 }),
    );

    expect(document.contracts.c?.version).toBe('1.0.0');
    expect(developerRepository()).toEqual({ bare: 'false', fetchedIntoWorktree: false });
  });

  it('exportTree: the tree of the named repository', () => {
    const tree = asInHook(() => exportTree(peer, 'main'));
    try {
      expect(readFileSync(join(tree.dir, SNAPSHOT), 'utf8')).toBe(snapshotOf('1.0.0'));
    } finally {
      tree.dispose();
    }
  });
});
