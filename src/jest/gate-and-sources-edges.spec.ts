import childProcess from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { PeerSnapshotUnavailableError } from '../errors/peer-snapshot-unavailable.error';
import type { ZodLike } from '../index';
import { defineContract } from '../runtime/define-contract';
import { createSnapshot } from '../snapshot/create-snapshot';
import { serializeSnapshot } from '../snapshot/serialize-snapshot';
import { loadPeerSnapshot } from '../sources/load-peer-snapshot';
import { readDeployedRecord } from '../sources/read-deployed-record';
import { recordDeployed } from '../sources/record-deployed';
import { gitFixture } from '../testing/git-fixture';
import { runSource } from '../testing/run-source';
import { gateChecks } from './gate-checks';

/**
 * The gate and the snapshot sources at the edges: the `./jest` subpath outside jest, rewriting
 * the snapshot in CI, the time ceiling for the WHOLE snapshot retrieval, an uppercase hash,
 * the `ZodLike` export.
 */
const root = mkdtempSync(join(tmpdir(), 'contracts-gate-edges-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('the ./jest subpath outside jest (vitest, node:test)', () => {
  it('the import does not throw, the checks are registered by custom describe/it', () => {
    const run = runSource(`
const gate = require(${JSON.stringify(join(__dirname, 'index.ts'))});
const names = [];
gate.contractsGate(
  { root: ${JSON.stringify(root)}, snapshot: () => lib.createSnapshot({}), committed: 'x.json', minContracts: 1 },
  { describe: (name, body) => { names.push('describe ' + name); body(); }, it: (name) => names.push('it ' + name) },
);
process.stdout.write(JSON.stringify(names));
`);
    expect(run.status).toBe(0);
    expect(JSON.parse(run.stdout)).toEqual([
      'describe contracts',
      'it the snapshot matches the committed one (x.json)',
      'it the sample did not degenerate: at least 1 contract(s)',
    ]);
  });
});

describe('runtime gate: a read that returned a Promise', () => {
  it('an example rejection, not a silent "read"', () => {
    const writer = defineContract({
      name: 'p',
      version: '1.0.0',
      schema: z.object({ a: z.string() }),
      examples: [{ a: 'x' }],
    });
    const reader = defineContract({ name: 'p', version: '1.0.0', schema: z.object({ a: z.string() }) });
    writeFileSync(join(root, 'promise-peer.json'), serializeSnapshot(createSnapshot({ writes: [writer] })));
    const snapshot = () => createSnapshot({ reads: [reader] });
    writeFileSync(join(root, 'promise-mine.json'), serializeSnapshot(snapshot()));
    const asyncReader = {
      name: 'p',
      versionField: 'contractVersion',
      read: () => Promise.reject(new Error('asynchronously')),
    };
    const { checks } = gateChecks({
      root,
      snapshot,
      committed: 'promise-mine.json',
      minContracts: 1,
      runtime: [asyncReader],
      peers: [{ name: 'w', source: { kind: 'file', path: 'promise-peer.json' } }],
    });
    const violations = checks.find((check) => check.name.includes('no violations outside the known')) as {
      run: () => void;
    };
    expect(() => violations.run()).toThrow(/example-rejected examples\[0\].*read returned a Promise/s);
  });
});

describe('CONTRACTS_UPDATE=1 in CI', () => {
  const contract = defineContract({ name: 'c', version: '1.0.0', schema: z.object({ a: z.string() }) });
  const snapshot = () => createSnapshot({ writes: [contract] });
  const committedCheck = () =>
    gateChecks({ root, snapshot, committed: 'ci.snapshot.json', minContracts: 1 }).checks[0] as {
      run: () => void;
    };
  const put = (key: string, value: string | undefined): void => {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  };
  const withEnv = (
    env: { readonly CONTRACTS_UPDATE?: string; readonly CI?: string | undefined },
    action: () => void,
  ): void => {
    const saved = { update: process.env.CONTRACTS_UPDATE, ci: process.env.CI };
    put('CONTRACTS_UPDATE', env.CONTRACTS_UPDATE);
    put('CI', env.CI);
    try {
      action();
    } finally {
      put('CONTRACTS_UPDATE', saved.update);
      put('CI', saved.ci);
    }
  };

  it('in CI a rejection, not a snapshot rewritten and immediately matched', () => {
    withEnv({ CONTRACTS_UPDATE: '1', CI: 'true' }, () => {
      expect(() => committedCheck().run()).toThrow(/CONTRACTS_UPDATE=1 in CI/);
    });
  });

  it('control: locally (no CI or CI=false) it rewrites', () => {
    for (const ci of [undefined, 'false', '0']) {
      rmSync(join(root, 'ci.snapshot.json'), { force: true });
      withEnv({ CONTRACTS_UPDATE: '1', CI: ci }, () => {
        expect(() => committedCheck().run()).not.toThrow();
      });
      expect(readFileSync(join(root, 'ci.snapshot.json'), 'utf8')).toContain('"c"');
    }
  });
});

describe('the time ceiling is for the whole snapshot retrieval, not for every git call', () => {
  it('every git call gets the remainder; when it is exhausted, a rejection before the next call', () => {
    const calls: Array<{ readonly args: readonly string[]; readonly timeout: unknown }> = [];
    let clock = 1_000_000;
    // The work moves the clock itself: every git call "takes" 600 ms.
    const now = jest.spyOn(Date, 'now').mockImplementation(() => clock);
    const spawn = jest.spyOn(childProcess, 'spawnSync').mockImplementation(((
      _command: string,
      args: readonly string[],
      options: { timeout?: number },
    ) => {
      calls.push({ args, timeout: options.timeout });
      clock += 600;
      return {
        status: 0,
        stdout: Buffer.from(''),
        stderr: Buffer.from(''),
        pid: 1,
        output: [],
        signal: null,
      };
    }) as unknown as typeof childProcess.spawnSync);
    let error: unknown;
    try {
      loadPeerSnapshot(
        { kind: 'clone', url: 'https://example.invalid/r.git', ref: 'main', path: 'c.json' },
        { timeoutMs: 1000 },
      );
    } catch (caught) {
      error = caught;
    } finally {
      spawn.mockRestore();
      now.mockRestore();
    }
    // init takes the whole budget, fetch the remaining 400 ms, show is not called: the budget is exhausted.
    expect(calls.map((call) => [call.args[0], call.timeout])).toEqual([
      ['init', 1000],
      ['fetch', 400],
    ]);
    expect(error).toBeInstanceOf(PeerSnapshotUnavailableError);
    expect(String((error as Error).message)).toMatch(/the time ceiling of 1000 ms/);
  });
});

describe('deployed revision record: an uppercase hash is the same commit', () => {
  it('recordDeployed and readDeployedRecord lower-case it', () => {
    const upper = 'ABCDEF0123456789ABCDEF0123456789ABCDEF01';
    const file = join(root, 'rec.json');
    expect(recordDeployed(file, { peer: 'p', ref: upper, snapshotPath: 's.json' }).ref).toBe(
      upper.toLowerCase(),
    );
    writeFileSync(
      file,
      JSON.stringify({
        format: 'contracts-deployed/1',
        peer: 'p',
        ref: upper,
        snapshotPath: 's.json',
      }),
    );
    expect(readDeployedRecord(file).ref).toBe(upper.toLowerCase());
    writeFileSync(
      file,
      JSON.stringify({
        format: 'contracts-deployed/1',
        peer: 'p',
        ref: 'main',
        snapshotPath: 's.json',
      }),
    );
    expect(() => readDeployedRecord(file)).toThrow('is not a full commit hash');
  });
});

describe('ZodLike is exported from the root', () => {
  it('a wrapper around defineContract can be typed without Contract<O, I, W>', () => {
    const wrap = <S extends ZodLike>(schema: S) => defineContract({ name: 'w', version: '1.0.0', schema });
    expect(wrap(z.object({ a: z.string() })).name).toBe('w');
    expect(serializeSnapshot(createSnapshot({ writes: [wrap(z.object({ a: z.string() }))] }))).toContain(
      '"w"',
    );
  });
});

describe('fetch by a commit hash that is not a branch tip (a local bare repository, file://)', () => {
  const peerSnapshot = (version: string): string =>
    serializeSnapshot(
      createSnapshot({
        writes: [defineContract({ name: 'c', version, schema: z.object({ a: z.string() }) })],
      }),
    );
  const work = join(root, 'sha-work');
  gitFixture.init(work);
  const old = gitFixture.commit(work, { 'c.json': peerSnapshot('1.0.0') }, 'one');
  gitFixture.commit(work, { 'c.json': peerSnapshot('1.1.0') }, 'two');
  const bare = join(root, 'sha-bare.git');
  childProcess.execFileSync('git', ['clone', '-q', '--bare', work, bare], { timeout: 30_000 });
  const url = `file://${bare}`;
  const withProtocol = <T>(version: string | undefined, action: () => T): T => {
    const keys = ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0'] as const;
    const saved = keys.map((key) => process.env[key]);
    if (version !== undefined) {
      process.env.GIT_CONFIG_COUNT = '1';
      process.env.GIT_CONFIG_KEY_0 = 'protocol.version';
      process.env.GIT_CONFIG_VALUE_0 = version;
    }
    try {
      return action();
    } finally {
      keys.forEach((key, index) => {
        if (saved[index] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = saved[index];
        }
      });
    }
  };

  it('protocol v2 serves a reachable commit by hash: the snapshot of that revision', () => {
    const document = withProtocol(undefined, () =>
      loadPeerSnapshot({ kind: 'clone', url, ref: old, path: 'c.json' }, { timeoutMs: 30_000 }),
    );
    expect(document.contracts.c?.version).toBe('1.0.0');
  });

  it('protocol v0 without uploadpack.allowReachableSHA1InWant: "not checked", not a foreign revision', () => {
    expect(() =>
      withProtocol('0', () =>
        loadPeerSnapshot({ kind: 'clone', url, ref: old, path: 'c.json' }, { timeoutMs: 30_000 }),
      ),
    ).toThrow(PeerSnapshotUnavailableError);
  });

  it('protocol v0 with uploadpack.allowReachableSHA1InWant=true: the snapshot of that revision', () => {
    childProcess.execFileSync('git', ['-C', bare, 'config', 'uploadpack.allowReachableSHA1InWant', 'true']);
    try {
      const document = withProtocol('0', () =>
        loadPeerSnapshot({ kind: 'clone', url, ref: old, path: 'c.json' }, { timeoutMs: 30_000 }),
      );
      expect(document.contracts.c?.version).toBe('1.0.0');
    } finally {
      childProcess.execFileSync('git', [
        '-C',
        bare,
        'config',
        '--unset',
        'uploadpack.allowReachableSHA1InWant',
      ]);
    }
  });
});
