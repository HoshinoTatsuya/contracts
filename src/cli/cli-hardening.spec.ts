import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { z } from 'zod';

import { PeerSnapshotUnavailableError } from '../errors/peer-snapshot-unavailable.error';
import { defineContract } from '../runtime/define-contract';
import { createSnapshot } from '../snapshot/create-snapshot';
import { serializeSnapshot } from '../snapshot/serialize-snapshot';
import { exportTree } from '../sources/export-tree';
import { loadPeerSnapshot } from '../sources/load-peer-snapshot';
import { gitFixture } from '../testing/git-fixture';
import { runCli } from './run-cli';

/**
 * The CLI and the sources on input from the CI configuration: a typo in the selection, a repeated
 * flag, a revision and a path starting with a hyphen.
 */
const root = mkdtempSync(join(tmpdir(), 'contracts-cli-hardening-'));
const repo = join(root, 'repo');
const task = (schema: z.ZodType) => defineContract({ name: 'scan-task', version: '1.0.0', schema });

const cli = (...argv: string[]): { readonly code: number; readonly out: string } => {
  let out = '';
  const code = runCli(argv, {
    cwd: root,
    stdout: (text) => {
      out += text;
    },
    stderr: (text) => {
      out += text;
    },
  });
  return { code, out };
};

beforeAll(() => {
  writeFileSync(
    join(root, 'w.json'),
    serializeSnapshot(createSnapshot({ writes: [task(z.object({ id: z.string() }))] })),
  );
  writeFileSync(
    join(root, 'r.json'),
    serializeSnapshot(createSnapshot({ reads: [task(z.object({ id: z.number() }))] })),
  );
  gitFixture.init(repo);
  gitFixture.commit(
    repo,
    {
      'contracts.snapshot.json': serializeSnapshot(
        createSnapshot({ reads: [task(z.object({ id: z.string() }))] }),
      ),
    },
    'x',
  );
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('CLI: selection and flags', () => {
  it('control: without --only the incompatibility is visible (code 1)', () => {
    expect(cli('check', '--mine', 'w.json', '--peer', 'r.json').code).toBe(1);
  });

  it('--only with a typo is NOT CHECKED, not "compatible"', () => {
    expect(cli('check', '--mine', 'w.json', '--peer', 'r.json', '--only', 'scan-taks').code).toBe(2);
  });

  it('--only of commas only is NOT CHECKED', () => {
    expect(cli('check', '--mine', 'w.json', '--peer', 'r.json', '--only', ',').code).toBe(2);
  });

  it('a repeated flag is a rejection, not "the last one wins"', () => {
    const outcome = cli(
      'check',
      '--mine',
      'w.json',
      '--peer',
      'r.json',
      '--mode',
      'mirror',
      '--mode',
      'compatible',
    );
    expect(outcome.code).toBe(2);
    expect(outcome.out).toContain('--mode');
  });
});

describe('git: arguments with a leading hyphen', () => {
  it('a revision is a rejection, there is no file from --output', () => {
    const marker = join(root, 'written-by-ref');
    const outcome = cli(
      'check',
      '--mine',
      'w.json',
      '--peer',
      `git:repo#--output=${marker}:contracts.snapshot.json`,
    );
    expect(outcome.code).toBe(2);
    expect(readdirSync(root).filter((name) => name.startsWith('written-by-ref'))).toEqual([]);
  });

  it('a remote repository URL is a rejection before the git call', () => {
    expect(() =>
      loadPeerSnapshot({ kind: 'clone', url: '--depth=1', ref: 'HEAD', path: 'contracts.snapshot.json' }),
    ).toThrow('starts with "-"');
  });

  it('a path is a rejection', () => {
    expect(() => loadPeerSnapshot({ kind: 'git', repo, ref: 'HEAD', path: '-x' })).toThrow(
      PeerSnapshotUnavailableError,
    );
  });

  it('exportTree: a revision is a rejection, there is no archive', () => {
    const archive = join(root, 'archive-by-ref.tar');
    expect(() => exportTree(repo, `--output=${archive}`)).toThrow(PeerSnapshotUnavailableError);
    expect(existsSync(archive)).toBe(false);
  });

  it('control: an ordinary revision is read', () => {
    const document = loadPeerSnapshot({ kind: 'git', repo, ref: 'HEAD', path: 'contracts.snapshot.json' });
    expect(Object.keys(document.contracts)).toEqual(['scan-task']);
  });
});

/**
 * The second line of defence separately from the first: git positional arguments are separated by
 * `--end-of-options` (a git stub on PATH records its arguments). Without
 * this check removing `--end-of-options` would be masked by the rejection on the leading "-".
 */
describe('git: positional arguments after --end-of-options', () => {
  const unix = process.platform === 'win32' ? it.skip : it;
  const stub = join(root, 'stub-bin');
  const log = join(root, 'git-args.log');
  const run = (call: () => unknown): string[] => {
    rmSync(log, { force: true });
    const saved = process.env.PATH;
    process.env.PATH = `${stub}${delimiter}${saved ?? ''}`;
    try {
      call();
    } catch {
      // The stub answers with a rejection: what matters are the arguments it was called with.
    } finally {
      process.env.PATH = saved;
    }
    return existsSync(log) ? readFileSync(log, 'utf8').split('\n') : [];
  };
  const positional = (args: readonly string[]): string | undefined =>
    args[args.indexOf('--end-of-options') + 1];

  beforeAll(() => {
    mkdirSync(stub, { recursive: true });
    writeFileSync(
      join(stub, 'git'),
      `#!/bin/sh\nif [ "$1" = "init" ]; then exit 0; fi\nfor a in "$@"; do printf '%s\\n' "$a" >> '${log}'; done\nexit 1\n`,
    );
    chmodSync(join(stub, 'git'), 0o755);
  });

  unix('show [skipped on Windows: the git stub is a shell script]', () => {
    const args = run(() =>
      loadPeerSnapshot({ kind: 'git', repo, ref: 'HEAD', path: 'contracts.snapshot.json' }),
    );
    expect(positional(args)).toBe('HEAD:contracts.snapshot.json');
  });

  unix('fetch [skipped on Windows: the git stub is a shell script]', () => {
    const args = run(() =>
      loadPeerSnapshot({ kind: 'clone', url: 'https://example.invalid/r.git', ref: 'main', path: 'c.json' }),
    );
    expect([positional(args), args.includes('fetch')]).toEqual(['https://example.invalid/r.git', true]);
  });

  unix('archive [skipped on Windows: the git stub is a shell script]', () => {
    const args = run(() => exportTree(repo, 'HEAD'));
    expect([positional(args), args.includes('archive')]).toEqual(['HEAD', true]);
  });
});
