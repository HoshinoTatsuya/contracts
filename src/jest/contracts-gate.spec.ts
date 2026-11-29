import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { defineContract } from '../runtime/define-contract';
import { createSnapshot } from '../snapshot/create-snapshot';
import { serializeSnapshot } from '../snapshot/serialize-snapshot';

/**
 * The gate is a thin wrapper that registers describe/it in the PROJECT spec.
 * The SOURCE is checked (not the built dist: otherwise a source edit would not be
 * checked by anything before the build) with real jest on a fixture project: that
 * green passes, that every divergence fails EXACTLY its own check and that
 * `CONTRACTS_UPDATE=1` rewrites the snapshot. The check logic is checked separately and in
 * process by `gate-checks.spec.ts`.
 */
const PACKAGE = join(__dirname, '..', '..');
const SOURCE = join(PACKAGE, 'src');
const JEST = join(PACKAGE, 'node_modules', '.bin', 'jest');

const root = mkdtempSync(join(tmpdir(), 'contracts-gate-'));
const PEER = join(root, 'peer.snapshot.json');

const GATE_SPEC = `
const { contractsGate } = require(${JSON.stringify(join(SOURCE, 'jest', 'index.ts'))});
const { defineContract, createSnapshot } = require(${JSON.stringify(join(SOURCE, 'index.ts'))});
const { z } = require(${JSON.stringify(require.resolve('zod'))});
let id = z.string();
if (process.env.REFINE === '1') id = id.refine((value) => value !== 'forbidden', 'forbidden id');
const shape = { id, hosts: z.array(z.string()) };
if (process.env.EXTRA === '1') shape.trace = z.string();
const task = defineContract({ name: 'task', version: '1.0.0', schema: z.object(shape), wire: { queue: 'tasks' } });
// A long snapshot build (the TypeScript compiler on a cold machine) is a synchronous block.
const SLOW_MS = Number(process.env.SLOW_MS ?? 0);
const block = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
if (process.env.ASYNC_CONTROL === '1') {
  it('control: an asynchronous check longer than the timeout', () => new Promise((done) => setTimeout(done, SLOW_MS)));
}
contractsGate({
  root: ${JSON.stringify(root)},
  snapshot: () => {
    if (SLOW_MS > 0) block(SLOW_MS);
    return createSnapshot({ reads: [task] });
  },
  committed: 'contracts.snapshot.json',
  minContracts: Number(process.env.MIN ?? 1),
  peers: [{ name: 'producer', source: { kind: 'file', path: process.env.PEER }, known: JSON.parse(process.env.KNOWN ?? '{}') }],
  runtime: [task],
});
`;

interface Outcome {
  readonly status: number | null;
  readonly failed: string[];
  readonly passed: number;
  readonly suiteError: string;
}

const withoutCi = (source: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const { CI: _ci, ...rest } = source;
  return rest;
};

const run = (env: Record<string, string> = {}): Outcome => {
  writeFileSync(join(root, 'gate.spec.js'), GATE_SPEC);
  const config = join(root, 'jest.config.json');
  writeFileSync(
    config,
    JSON.stringify({
      rootDir: root,
      testMatch: ['**/gate.spec.js'],
      testEnvironment: 'node',
      moduleFileExtensions: ['js', 'ts', 'json'],
      transform: {
        '^.+\\.ts$': [
          require.resolve('ts-jest'),
          { tsconfig: join(PACKAGE, 'tsconfig.json'), isolatedModules: true },
        ],
      },
      ...(env.TEST_TIMEOUT === undefined ? {} : { testTimeout: Number(env.TEST_TIMEOUT) }),
    }),
  );
  const report = join(root, 'report.json');
  rmSync(report, { force: true });
  const child = spawnSync(
    JEST,
    // `--projects root`: jest 30.5.2 with `--config` also looks for a config upwards from the process directory and without
    // it fails with "Could not find a config file" (30.1 does not), and in the case "the process directory is not root" there is none there.
    ['--config', config, '--projects', root, '--json', '--outputFile', report, '--maxWorkers=1', '--ci'],
    {
      cwd: env.CWD ?? root,
      encoding: 'utf8',
      // The fixture project is like a developer's: the runner CI is removed (writing the snapshot in CI is a rejection, that is a separate check).
      env: { ...withoutCi(process.env), PEER, ...env },
      timeout: 50_000,
    },
  );
  const parsed = JSON.parse(readFileSync(report, 'utf8')) as {
    testResults: Array<{ message: string; assertionResults: Array<{ fullName: string; status: string }> }>;
  };
  const results = parsed.testResults.flatMap((suite) => suite.assertionResults);
  return {
    status: child.status,
    failed: results.filter((result) => result.status === 'failed').map((result) => result.fullName),
    passed: results.filter((result) => result.status === 'passed').length,
    suiteError: parsed.testResults.map((suite) => suite.message).join('\n'),
  };
};

const writerSnapshot = (examples: unknown[]): string =>
  serializeSnapshot(
    createSnapshot({
      writes: [
        defineContract({
          name: 'task',
          version: '1.1.0',
          schema: z.object({ id: z.string(), hosts: z.array(z.string()), weight: z.number().optional() }),
          wire: { queue: 'tasks' },
          examples,
        }),
      ],
    }),
  );

const TITLES = {
  committed: 'contracts the snapshot matches the committed one (contracts.snapshot.json)',
  sample: 'contracts the sample did not degenerate: at least 1 contract(s)',
  fetched: `contracts producer: the other side's snapshot is obtained (file:${PEER})`,
  compatible: 'contracts producer: compatibility (compatible): no violations outside the known divergences',
  unproven: 'contracts producer: compatibility (compatible): no "not proven" outside the known divergences',
  known: 'contracts producer: compatibility (compatible): known divergences have a reason and still exist',
};

beforeAll(() => {
  writeFileSync(PEER, writerSnapshot([{ id: 'forbidden', hosts: [] }]));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('contractsGate on a fixture project', () => {
  it('no committed snapshot: only its check is red; CONTRACTS_UPDATE=1 writes it', () => {
    expect(run()).toMatchObject({ status: 1, failed: [TITLES.committed], passed: 4 });
    expect(run({ CONTRACTS_UPDATE: '1' })).toMatchObject({ status: 0, failed: [], passed: 5 });
    expect(readFileSync(join(root, 'contracts.snapshot.json'), 'utf8')).toContain('"role": "reader"');
    expect(run()).toMatchObject({ status: 0, failed: [], passed: 5 });
  });

  it('the contract changed in the code: "the snapshot is stale" and compatibility with the producer are red', () => {
    expect(run({ EXTRA: '1' })).toMatchObject({
      status: 1,
      failed: [TITLES.committed, TITLES.compatible],
      passed: 3,
    });
  });

  it('the other side snapshot is not obtained: red, not a skip', () => {
    expect(run({ PEER: join(root, 'nope.json') })).toMatchObject({
      status: 1,
      failed: [TITLES.fetched.replace(PEER, join(root, 'nope.json')), TITLES.compatible, TITLES.unproven],
    });
  });

  it('reader refine: "not proven" in the snapshot, the writer example is rejected by the runtime parse', () => {
    expect(run({ REFINE: '1', CONTRACTS_UPDATE: '1' })).toMatchObject({
      status: 1,
      failed: [TITLES.compatible, TITLES.unproven],
      passed: 3,
    });
  });

  it('a known divergence allows a violation; a stale one is red', () => {
    const reason = 'the reader moves to the new schema in the next release, allowed until then';
    const known = { 'task example-rejected examples[0]': reason, 'task not-proven id': reason };
    expect(run({ REFINE: '1', KNOWN: JSON.stringify(known) })).toMatchObject({
      status: 0,
      failed: [],
      passed: 6,
    });
    // A snapshot without refine: both entries are stale.
    expect(run({ CONTRACTS_UPDATE: '1', KNOWN: JSON.stringify(known) })).toMatchObject({
      status: 1,
      failed: [TITLES.known],
    });
  });

  it('a long snapshot build does not hit the jest timeout: the gate checks are synchronous', () => {
    // A control in the same fixture: an asynchronous check of the same length is caught by the timeout,
    // so the ceiling works, and the synchronous gate is not affected by it.
    const slow = { SLOW_MS: '800', TEST_TIMEOUT: '200' };
    expect(run(slow)).toMatchObject({ status: 0, failed: [], passed: 5 });
    expect(run({ ...slow, ASYNC_CONTROL: '1' })).toMatchObject({
      status: 1,
      failed: ['control: an asynchronous check longer than the timeout'],
      passed: 5,
    });
  });

  it('a relative source path is from the gate root, not from the jest process directory', () => {
    expect(run({ PEER: 'peer.snapshot.json', CWD: tmpdir() })).toMatchObject({ status: 0, failed: [] });
  });

  it('minContracts 0 is a gate registration rejection', () => {
    const outcome = run({ MIN: '0' });
    expect([outcome.status, outcome.suiteError]).toEqual([
      1,
      expect.stringContaining('minContracts must be at least 1'),
    ]);
  });
});
