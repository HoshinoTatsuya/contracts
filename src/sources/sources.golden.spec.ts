import childProcess from 'node:child_process';
import fs, { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { defineContract } from '../runtime/define-contract';
import { createSnapshot } from '../snapshot/create-snapshot';
import { serializeSnapshot } from '../snapshot/serialize-snapshot';
import { gitFixture } from '../testing/git-fixture';
import type { PeerSource } from '../types/peer-source.type';
import { describeSource } from './describe-source';
import { exportTree } from './export-tree';
import { loadPeerSnapshot } from './load-peer-snapshot';
import { parsePeerSource } from './parse-peer-source';
import { readDeployedRecord } from './read-deployed-record';
import { recordDeployed } from './record-deployed';

/**
 * A "golden" table of snapshot sources: parsing a source string at the edges
 * (`#`/`:`/`@` at the start and at the end), the exact text of every retrieval rejection (the source
 * label, the git call, its code and output), path normalization for git, passing
 * the time ceiling, temporary directories are removed and are not created in the process
 * directory. The expectations were written from the built package and read by eye.
 */
const root = mkdtempSync(join(tmpdir(), 'contracts-sources-golden-'));
const repo = join(root, 'repo');
let sha = '';
beforeAll(() => {
  gitFixture.init(repo);
  sha = gitFixture.commit(
    repo,
    {
      'dir/s.json': serializeSnapshot(
        createSnapshot({ reads: [defineContract({ name: 'm', version: '1.0.0', schema: z.object({}) })] }),
      ),
      'bad.json': 'not json',
    },
    'snapshot',
  );
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});
const outcome = (run: () => unknown): unknown => {
  try {
    const result = run();
    return typeof result === 'object' && result !== null && 'contracts' in result
      ? `loaded:${Object.keys((result as { contracts: object }).contracts).join(',')}`
      : result;
  } catch (error) {
    return error instanceof Error
      ? `${error.name}: ${error.message.split(root).join('<root>').split(sha).join('<sha>')}`
      : String(error);
  }
};
const UNAVAILABLE = "PeerSnapshotUnavailableError: the other side's snapshot is not obtained";
// The library temporary directories are tracked by mkdtempSync calls, not by comparing the shared tmpdir
// (neighbouring specs in other workers create their own), and not by replacing TMPDIR (jest gives the spec a copy of
// process.env, os.tmpdir does not see it). Returns the directories created during the call that remained on disk.
const leftAfter = (run: () => void): string[] => {
  const created: string[] = [];
  const real = fs.mkdtempSync;
  const spy = jest.spyOn(fs, 'mkdtempSync').mockImplementation(((prefix: string, options?: unknown) => {
    const dir = real(prefix, options as BufferEncoding);
    created.push(dir);
    return dir;
  }) as typeof fs.mkdtempSync);
  try {
    run();
  } finally {
    spy.mockRestore();
  }
  expect(created.length).toBeGreaterThan(0);
  return created.filter((dir) => fs.existsSync(dir));
};

describe('parsePeerSource and describeSource', () => {
  const where = 'expected <where>#<ref>:<path>';
  const deployed = 'expected deployed:<record>@<repository>';
  it.each<readonly [string, unknown]>([
    ['git:#r:p', `${UNAVAILABLE} (git:#r:p): ${where}`],
    ['git:repo#ref:path', { kind: 'git', repo: 'repo', ref: 'ref', path: 'path' }],
    ['git:repo#:path', `${UNAVAILABLE} (git:repo#:path): ${where}`],
    ['git:repo#ref:', `${UNAVAILABLE} (git:repo#ref:): ${where}`],
    ['git:repo#ref', `${UNAVAILABLE} (git:repo#ref): ${where}`],
    ['git:repo', `${UNAVAILABLE} (git:repo): ${where}`],
    ['clone:u#r:p', { kind: 'clone', url: 'u', ref: 'r', path: 'p' }],
    ['deployed:@repo', `${UNAVAILABLE} (deployed:@repo): ${deployed}`],
    ['deployed:rec@', `${UNAVAILABLE} (deployed:rec@): ${deployed}`],
    ['deployed:rec', `${UNAVAILABLE} (deployed:rec): ${deployed}`],
    ['deployed:r@x', { kind: 'deployed', record: 'r', repo: 'x' }],
    ['file:', `${UNAVAILABLE} (file:): empty path`],
    ['', `${UNAVAILABLE} (): empty path`],
    ['file:a.json', { kind: 'file', path: 'a.json' }],
    ['x/file:', { kind: 'file', path: 'x/file:' }],
  ])('%j', (text, expected) => {
    expect(outcome(() => parsePeerSource(text))).toEqual(expected);
  });

  it('the source label follows the kind and parses back into the same source', () => {
    const sources: PeerSource[] = [
      { kind: 'file', path: 'a' },
      { kind: 'git', repo: 'r', ref: 'v', path: 'p' },
      { kind: 'clone', url: 'u', ref: 'v', path: 'p' },
      { kind: 'deployed', record: 'rec', repo: 'r' },
    ];
    expect(sources.map(describeSource)).toEqual(['file:a', 'git:r#v:p', 'clone:u#v:p', 'deployed:rec@r']);
    expect(sources.map((source) => parsePeerSource(describeSource(source)))).toEqual(sources);
  });
});

describe('loadPeerSnapshot: retrieval and rejections', () => {
  const git = (path: string, options: { readonly timeoutMs?: number } = {}): unknown =>
    outcome(() => loadPeerSnapshot({ kind: 'git', repo, ref: sha, path }, options));
  const label = (path: string): string => `${UNAVAILABLE} (git:<root>/repo#<sha>:${path})`;

  it('the path for git: a leading ./ is stripped, a backslash becomes a slash; ./ inside the path stays as is (git rejects it)', () => {
    expect(git('./dir/s.json')).toBe('loaded:m');
    expect(git('dir\\s.json')).toBe('loaded:m');
    expect(git('dir/./s.json')).toBe(
      `${label('dir/./s.json')}: git -C <root>/repo show --end-of-options <sha>:dir/./s.json exited with code 128: fatal: path 'dir/./s.json' exists on disk, but not in '<sha>'`,
    );
  });

  it('git failed: the call, the code and the git output without the trailing line break', () => {
    expect(git('missing.json')).toBe(
      `${label('missing.json')}: git -C <root>/repo show --end-of-options <sha>:missing.json exited with code 128: fatal: path 'missing.json' does not exist in '<sha>'`,
    );
  });

  it('not a snapshot: a retrieval rejection with the parse reason', () => {
    expect(git('bad.json')).toBe(
      `${label('bad.json')}: git:<root>/repo#<sha>:bad.json: not a contracts snapshot: not JSON (Unexpected token 'o', "not json" is not valid JSON)`,
    );
  });

  it('the time ceiling reaches git: 1 ms gives a rejection with the full call', () => {
    // The ceiling is for the whole retrieval: exhausted before the git call it is a budget rejection, during it a git ETIMEDOUT; both are rejections.
    const exhausted = (prefix: string, call: string): RegExp =>
      new RegExp(
        `^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: (?:${call.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: spawnSync git ETIMEDOUT|the time ceiling of 1 ms for obtaining the snapshot is exhausted)$`,
      );
    expect(git('dir/s.json', { timeoutMs: 1 })).toMatch(
      exhausted(label('dir/s.json'), 'git -C <root>/repo show --end-of-options <sha>:dir/s.json'),
    );
    let cloned: unknown;
    const left = leftAfter(() => {
      cloned = outcome(() =>
        loadPeerSnapshot(
          { kind: 'clone', url: `file://${repo}`, ref: 'main', path: 'dir/s.json' },
          { timeoutMs: 1 },
        ),
      );
    });
    expect(cloned).toMatch(
      exhausted(`${UNAVAILABLE} (clone:file://<root>/repo#main:dir/s.json)`, 'git init -q'),
    );
    expect(left).toEqual([]);
  });

  it('git arguments starting with "-" or empty are a rejection naming the argument', () => {
    const option = 'starts with "-": git would take it for an option';
    expect(outcome(() => loadPeerSnapshot({ kind: 'git', repo, ref: '-x', path: 'p' }))).toBe(
      `${UNAVAILABLE} (git:<root>/repo#-x:p): revision "-x" ${option}`,
    );
    expect(outcome(() => loadPeerSnapshot({ kind: 'git', repo, ref: '', path: 'p' }))).toBe(
      `${UNAVAILABLE} (git:<root>/repo#:p): revision: empty value`,
    );
    expect(outcome(() => loadPeerSnapshot({ kind: 'git', repo, ref: sha, path: '-p' }))).toBe(
      `${label('-p')}: path "-p" ${option}`,
    );
    expect(outcome(() => loadPeerSnapshot({ kind: 'clone', url: '-u', ref: sha, path: 'p' }))).toBe(
      `${UNAVAILABLE} (clone:-u#<sha>:p): repository URL "-u" ${option}`,
    );
    expect(outcome(() => loadPeerSnapshot({ kind: 'clone', url: 'file:///x', ref: '-r', path: 'p' }))).toBe(
      `${UNAVAILABLE} (clone:file:///x#-r:p): revision "-r" ${option}`,
    );
    expect(
      outcome(() => loadPeerSnapshot({ kind: 'clone', url: 'file:///x', ref: 'main', path: '-p' })),
    ).toBe(`${UNAVAILABLE} (clone:file:///x#main:-p): path "-p" ${option}`);
  });

  it('no repository, file, snapshot in the directory: what is missing is named', () => {
    expect(
      outcome(() => loadPeerSnapshot({ kind: 'git', repo: join(root, 'none'), ref: sha, path: 'p' })),
    ).toBe(`${UNAVAILABLE} (git:<root>/none#<sha>:p): no repository <root>/none`);
    expect(outcome(() => loadPeerSnapshot({ kind: 'file', path: join(root, 'none.json') }))).toBe(
      `${UNAVAILABLE} (file:<root>/none.json): no such file or directory`,
    );
    expect(outcome(() => loadPeerSnapshot({ kind: 'file', path: repo }))).toBe(
      `${UNAVAILABLE} (file:<root>/repo): the directory has no contracts.snapshot.json`,
    );
  });

  it('a remote clone goes into a temporary directory, not into the process directory; the directory is removed', () => {
    const cwd = mkdtempSync(join(root, 'cwd-'));
    const previous = process.cwd();
    let cloned: unknown;
    process.chdir(cwd);
    let left: string[];
    try {
      left = leftAfter(() => {
        cloned = outcome(() =>
          loadPeerSnapshot({ kind: 'clone', url: `file://${repo}`, ref: 'main', path: 'dir/s.json' }),
        );
      });
    } finally {
      process.chdir(previous);
    }
    expect(cloned).toBe('loaded:m');
    expect(existsSync(join(cwd, '.git'))).toBe(false);
    expect(left).toEqual([]);
  });
});

describe('exportTree', () => {
  it('rejections are named by revision and repository; the tree is removed by dispose', () => {
    expect(outcome(() => exportTree(join(root, 'none'), 'main'))).toBe(
      `${UNAVAILABLE} (git:<root>/none#main): no repository <root>/none`,
    );
    expect(outcome(() => exportTree(repo, '-x'))).toBe(
      `${UNAVAILABLE} (git:<root>/repo#-x): revision "-x" starts with "-": git would take it for an option`,
    );
    expect(outcome(() => exportTree(repo, 'nope'))).toBe(
      `${UNAVAILABLE} (git:<root>/repo#nope): git -C <root>/repo archive --format=tar --end-of-options nope exited with code 128: fatal: not a valid object name: nope`,
    );
    const tree = exportTree(repo, sha);
    expect(existsSync(join(tree.dir, 'dir', 's.json'))).toBe(true);
    tree.dispose();
    expect(existsSync(tree.dir)).toBe(false);
    // A repeated dispose is not an error: the cleanup in the caller's finally may run twice.
    expect(() => tree.dispose()).not.toThrow();
  });

  it('tar failed: a rejection with its output, the temporary directory is removed', () => {
    const bin = join(root, 'fake-tar');
    mkdirSync(bin, { recursive: true });
    writeFileSync(
      join(bin, 'tar'),
      '#!/bin/sh\necho "  tar is broken: a long reason, certainly more than sixty-four bytes of output  " >&2\nexit 2\n',
    );
    chmodSync(join(bin, 'tar'), 0o755);
    let exported: unknown;
    // tar is replaced at the call level: the spec PATH (a copy of process.env) does not reach spawnSync.
    const realSpawn = childProcess.spawnSync;
    const spawn = jest
      .spyOn(childProcess, 'spawnSync')
      .mockImplementation(((command: string, args: readonly string[], options: object) =>
        realSpawn(
          command === 'tar' ? join(bin, 'tar') : command,
          args,
          options,
        )) as typeof childProcess.spawnSync);
    let left: string[];
    try {
      left = leftAfter(() => {
        exported = outcome(() => exportTree(repo, sha));
      });
    } finally {
      spawn.mockRestore();
    }
    expect(exported).toBe(
      `${UNAVAILABLE} (git:<root>/repo#<sha>): tar -x: tar is broken: a long reason, certainly more than sixty-four bytes of output`,
    );
    expect(left).toEqual([]);
  });

  it.each([
    // tar failed early and stopped reading its input: the write side saw EPIPE, but the reason is tar's.
    ['EPIPE next to tar output: tar output wins', 'tar: unexpected EOF', 'tar: unexpected EOF'],
    // No tar output at all (no binary, killed): the spawn error is the only reason there is.
    ['spawn error without tar output: the spawn error', '', 'spawnSync tar EPIPE'],
  ])('tar failed, %s', (_title, stderr, reason) => {
    const realSpawn = childProcess.spawnSync;
    const spawn = jest.spyOn(childProcess, 'spawnSync').mockImplementation(((
      command: string,
      args: readonly string[],
      options: object,
    ) =>
      command === 'tar'
        ? {
            pid: 1,
            output: [],
            stdout: Buffer.alloc(0),
            stderr: Buffer.from(stderr),
            status: 2,
            signal: null,
            error: Object.assign(new Error('spawnSync tar EPIPE'), { code: 'EPIPE' }),
          }
        : realSpawn(command, args, options)) as typeof childProcess.spawnSync);
    let exported: unknown;
    try {
      exported = outcome(() => exportTree(repo, sha));
    } finally {
      spawn.mockRestore();
    }
    expect(exported).toBe(`${UNAVAILABLE} (git:<root>/repo#<sha>): tar -x: ${reason}`);
  });
});

describe('deployed revision record', () => {
  const FORMAT = 'contracts-deployed/1';
  const file = (): string => join(root, 'rec.json');
  const read = (body: unknown): unknown => {
    writeFileSync(file(), typeof body === 'string' ? body : JSON.stringify(body));
    return outcome(() => readDeployedRecord(file()));
  };
  const label = `${UNAVAILABLE} (deployed:<root>/rec.json)`;

  it('reading: every rejection with a reason; the hash is exactly 40 or 64 hex characters', () => {
    expect(outcome(() => readDeployedRecord(join(root, 'none.json')))).toBe(
      `${UNAVAILABLE} (deployed:<root>/none.json): no deployed revision record`,
    );
    expect(read('{')).toBe(
      `${label}: not JSON: Expected property name or '}' in JSON at position 1 (line 1 column 2)`,
    );
    expect(read({ format: 'x' })).toBe(`${label}: format field "x", expected ${FORMAT}`);
    const record = (ref: unknown) => ({ format: FORMAT, ref, snapshotPath: 's', peer: 'p' });
    for (const ref of ['abc', `x${sha}`, `${sha}x`, 'a']) {
      expect(read(record(ref))).toBe(
        `${label}: revision ${JSON.stringify(ref).split(sha).join('<sha>')} is not a full commit hash`,
      );
    }
    expect(read(record(1))).toBe(`${label}: revision 1 is not a full commit hash`);
    expect(read(record('a'.repeat(64)))).toEqual(record('a'.repeat(64)));
    expect(read(record(sha))).toEqual(record(sha));
    for (const broken of [
      { format: FORMAT, ref: sha, peer: 'p' },
      { format: FORMAT, ref: sha, snapshotPath: '', peer: 'p' },
      { format: FORMAT, ref: sha, snapshotPath: 's' },
    ]) {
      expect(read(broken)).toBe(`${label}: no snapshotPath or peer`);
    }
  });

  it('writing: the revision is a full hash, peer and path are not empty', () => {
    const write = (record: { peer: string; ref: string; snapshotPath: string }): unknown =>
      outcome(() => recordDeployed(join(root, 'w', 'd.json'), record));
    for (const ref of ['abc', `x${sha}`, `${sha}x`, 'a']) {
      expect(write({ peer: 'p', ref, snapshotPath: 's' })).toBe(
        `ContractDefinitionError: p (ref): revision ${JSON.stringify(ref).split(sha).join('<sha>')} is not a full commit hash`,
      );
    }
    expect(write({ peer: 'p', ref: 'a'.repeat(64), snapshotPath: 's' })).toEqual({
      format: FORMAT,
      peer: 'p',
      ref: 'a'.repeat(64),
      snapshotPath: 's',
    });
    expect(write({ peer: 'p', ref: sha, snapshotPath: '' })).toBe(
      'ContractDefinitionError: p: empty peer or snapshotPath',
    );
    expect(write({ peer: '', ref: sha, snapshotPath: 's' })).toBe(
      'ContractDefinitionError: : empty peer or snapshotPath',
    );
  });
});
