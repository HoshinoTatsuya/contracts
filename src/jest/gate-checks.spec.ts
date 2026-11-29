import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { CONTRACT_FORMAT } from '../constants/contract-format.constant';
import { PeerSnapshotUnavailableError } from '../errors/peer-snapshot-unavailable.error';
import { defineContract } from '../runtime/define-contract';
import { createSnapshot } from '../snapshot/create-snapshot';
import { serializeSnapshot } from '../snapshot/serialize-snapshot';
import type { ContractsGateOptions } from '../types/contracts-gate-options.type';
import type { GateCheck } from '../types/gate-check.type';
import { gateChecks } from './gate-checks';

/**
 * The gate logic runs in the spec process, on the source: every check on
 * its green case and on its own red one, with the reason text. The registration in jest
 * is checked separately by `contracts-gate.spec.ts` on a fixture project.
 */
let root = '';
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'contracts-gate-checks-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  delete process.env[CONTRACT_FORMAT.UPDATE_ENV];
});

const reader = (schema: z.ZodType = z.object({ id: z.string() })) =>
  defineContract({ name: 'task', version: '1.0.0', schema });
const writerSnapshot = (schema: z.ZodType, examples: unknown[] = []) =>
  serializeSnapshot(
    createSnapshot({ writes: [defineContract({ name: 'task', version: '1.0.0', schema, examples })] }),
  );
const run = (check: GateCheck | undefined): string => {
  if (check === undefined) {
    return 'no check';
  }
  try {
    check.run();
    return 'ok';
  } catch (error) {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  }
};
const byName = (checks: readonly GateCheck[], part: string): GateCheck | undefined =>
  checks.find((check) => check.name.includes(part));
const options = (over: Partial<ContractsGateOptions> = {}): ContractsGateOptions => ({
  root,
  snapshot: () => createSnapshot({ reads: [reader()] }),
  committed: 'contracts.snapshot.json',
  minContracts: 1,
  ...over,
});
const commit = (document: string): void => {
  writeFileSync(join(root, 'contracts.snapshot.json'), document);
};

describe('gateChecks: composition', () => {
  it('check names in order; the default title and a custom one', () => {
    writeFileSync(join(root, 'prev.json'), serializeSnapshot(createSnapshot({ reads: [reader()] })));
    writeFileSync(join(root, 'peer.json'), writerSnapshot(z.object({ id: z.string() })));
    const gate = gateChecks(
      options({
        previous: { source: { kind: 'file', path: 'prev.json' } },
        peers: [
          {
            name: 'producer',
            source: { kind: 'file', path: 'peer.json' },
            mode: 'aligned',
            known: { 'task field-unread x': 'a reason longer than thirty characters for the check' },
          },
        ],
      }),
    );
    expect(gate.title).toBe('contracts');
    expect(gate.checks.map((check) => check.name)).toEqual([
      'the snapshot matches the committed one (contracts.snapshot.json)',
      'the sample did not degenerate: at least 1 contract(s)',
      'change against file:prev.json: the previous snapshot is obtained',
      'change against file:prev.json: no violations outside the known divergences',
      'change against file:prev.json: no "not proven" outside the known divergences',
      "producer: the other side's snapshot is obtained (file:peer.json)",
      'producer: compatibility (aligned): no violations outside the known divergences',
      'producer: compatibility (aligned): no "not proven" outside the known divergences',
      'producer: compatibility (aligned): known divergences have a reason and still exist',
    ]);
    expect(gateChecks(options({ title: 'mine' })).title).toBe('mine');
    expect(gateChecks(options()).checks).toHaveLength(2);
  });

  it('known divergences not set or empty: no check of their own', () => {
    for (const known of [undefined, {}]) {
      const names = gateChecks(
        options({
          peers: [
            {
              name: 'producer',
              source: { kind: 'file', path: 'peer.json' },
              ...(known === undefined ? {} : { known }),
            },
          ],
        }),
      ).checks.map((check) => check.name);
      expect(names).toEqual([
        'the snapshot matches the committed one (contracts.snapshot.json)',
        'the sample did not degenerate: at least 1 contract(s)',
        "producer: the other side's snapshot is obtained (file:peer.json)",
        'producer: compatibility (compatible): no violations outside the known divergences',
        'producer: compatibility (compatible): no "not proven" outside the known divergences',
      ]);
    }
  });

  it.each([0, -1, Number.NaN])('minContracts %p is a registration rejection', (minContracts) => {
    expect(() => gateChecks(options({ minContracts }))).toThrow('minContracts must be at least 1');
  });
});

describe('gateChecks: snapshot and sample', () => {
  it('no committed snapshot is red; CONTRACTS_UPDATE=1 writes through the formatter; matched is green', () => {
    // Writing the snapshot is allowed only outside CI (the rejection in CI is a separate check): remove the runner's CI variable.
    const savedCi = process.env.CI;
    delete process.env.CI;
    try {
      const [committed] = gateChecks(options()).checks;
      expect(run(committed)).toBe(
        'Error: no committed snapshot contracts.snapshot.json: build it with CONTRACTS_UPDATE=1',
      );
      process.env[CONTRACT_FORMAT.UPDATE_ENV] = '1';
      const formatted: string[] = [];
      const [updating] = gateChecks(options({ formatter: (file) => formatted.push(file) })).checks;
      expect(run(updating)).toBe('ok');
      expect(formatted).toEqual([join(root, 'contracts.snapshot.json')]);
      process.env[CONTRACT_FORMAT.UPDATE_ENV] = '0';
      expect(run(gateChecks(options()).checks[0])).toBe('ok');
    } finally {
      if (savedCi === undefined) delete process.env.CI;
      else process.env.CI = savedCi;
    }
  });

  it('a stale snapshot is red with the contract name', () => {
    commit(serializeSnapshot(createSnapshot({ reads: [reader(z.object({ id: z.number() }))] })));
    expect(run(gateChecks(options()).checks[0])).toBe(
      'Error: snapshot contracts.snapshot.json is stale: task; rebuild it (CONTRACTS_UPDATE=1)',
    );
  });

  it('a contract only in the committed one is stale too', () => {
    commit(
      serializeSnapshot(
        createSnapshot({
          reads: [reader(), defineContract({ name: 'gone', version: '1.0.0', schema: z.object({}) })],
        }),
      ),
    );
    expect(run(gateChecks(options()).checks[0])).toContain('is stale: gone;');
  });

  it('stale contracts are listed by name, in order', () => {
    const named = (name: string) => defineContract({ name, version: '1.0.0', schema: z.object({}) });
    commit(serializeSnapshot(createSnapshot({ reads: [reader(), named('zeta')] })));
    const checks = gateChecks(
      options({ snapshot: () => createSnapshot({ reads: [reader(), named('alpha')] }) }),
    ).checks;
    expect(run(checks[0])).toBe(
      'Error: snapshot contracts.snapshot.json is stale: alpha, zeta; rebuild it (CONTRACTS_UPDATE=1)',
    );
  });

  it('a degenerated sample is red with the number', () => {
    const checks = gateChecks(options({ minContracts: 2 })).checks;
    expect(run(checks[1])).toBe('Error: the snapshot has 1 contract(s), expected at least 2');
    expect(run(gateChecks(options({ minContracts: 1 })).checks[1])).toBe('ok');
  });

  it('our side snapshot is built once for all checks', () => {
    let calls = 0;
    commit(serializeSnapshot(createSnapshot({ reads: [reader()] })));
    const checks = gateChecks(
      options({
        snapshot: () => {
          calls += 1;
          return createSnapshot({ reads: [reader()] });
        },
      }),
    ).checks;
    for (const check of checks) {
      check.run();
    }
    expect(calls).toBe(1);
  });
});

describe('gateChecks: the other side', () => {
  type Peer = NonNullable<ContractsGateOptions['peers']>[number];
  const peerChecks = (over: Partial<Peer> = {}, base: Partial<ContractsGateOptions> = {}) =>
    gateChecks(
      options({
        peers: [{ name: 'producer', source: { kind: 'file', path: 'peer.json' }, ...over }],
        ...base,
      }),
    ).checks;

  it('snapshot not obtained: "obtained" and compatibility are red, not skipped', () => {
    const checks = peerChecks();
    expect(run(byName(checks, "the other side's snapshot is obtained"))).toMatch(
      /^PeerSnapshotUnavailableError: /,
    );
    expect(() => byName(checks, 'violations')?.run()).toThrow(PeerSnapshotUnavailableError);
    expect(() => byName(checks, '"not proven"')?.run()).toThrow(PeerSnapshotUnavailableError);
  });

  it('compatible: all green; a relative path is from root', () => {
    writeFileSync(join(root, 'peer.json'), writerSnapshot(z.object({ id: z.string() })));
    const checks = peerChecks();
    expect(checks.slice(2).map(run)).toEqual(['ok', 'ok', 'ok']);
  });

  it('an obtained snapshot is cached: the file disappeared after the first check, the checks do not fail', () => {
    writeFileSync(join(root, 'peer.json'), writerSnapshot(z.object({ id: z.string() })));
    const checks = peerChecks();
    expect(run(byName(checks, 'obtained'))).toBe('ok');
    unlinkSync(join(root, 'peer.json'));
    expect(run(byName(checks, 'violations'))).toBe('ok');
  });

  it('a violation is red with the finding address; "not proven" is its own check', () => {
    writeFileSync(join(root, 'peer.json'), writerSnapshot(z.object({ id: z.number() })));
    const checks = peerChecks();
    expect(run(byName(checks, 'violations'))).toContain('1 violation(s):\n  task type-changed id — ');
    expect(run(byName(checks, '"not proven"'))).toBe('ok');
  });

  it('violations: one line per finding, with side labels', () => {
    writeFileSync(join(root, 'peer.json'), writerSnapshot(z.object({ id: z.number(), n: z.number() })));
    const checks = peerChecks(
      {},
      { snapshot: () => createSnapshot({ reads: [reader(z.object({ id: z.string(), n: z.string() }))] }) },
    );
    expect(run(byName(checks, 'violations'))).toBe(
      [
        'Error: producer: compatibility (compatible): 2 violation(s):',
        '  task type-changed id — writer producer → reader here: "id": the writer sends number, the reader expects string',
        '  task type-changed n — writer producer → reader here: "n": the writer sends number, the reader expects string',
      ].join('\n'),
    );
  });

  it('known: several stale and several without a reason, all by name', () => {
    writeFileSync(join(root, 'peer.json'), writerSnapshot(z.object({ id: z.number(), n: z.number() })));
    const reason = 'the reader moves to a number in the next release, allowed until then';
    const checks = peerChecks(
      {
        known: {
          'task type-changed id': 'short',
          'task type-changed n': 'short',
          'task field-unread x': reason,
          'task field-unread y': reason,
        },
      },
      { snapshot: () => createSnapshot({ reads: [reader(z.object({ id: z.string(), n: z.string() }))] }) },
    );
    expect(run(byName(checks, 'have a reason'))).toBe(
      'Error: producer: compatibility (compatible): stale: task field-unread x, task field-unread y; without a reason: task type-changed id, task type-changed n',
    );
  });

  it('"not proven" is its own red check, violations are green', () => {
    writeFileSync(join(root, 'peer.json'), writerSnapshot(z.object({ id: z.string() })));
    const checks = peerChecks(
      {},
      { snapshot: () => createSnapshot({ reads: [reader(z.object({ id: z.string().refine(Boolean) }))] }) },
    );
    expect(run(byName(checks, 'violations'))).toBe('ok');
    expect(run(byName(checks, '"not proven"'))).toContain('1 not proven:\n  task not-proven id — ');
  });

  it('a known divergence allows a violation; stale and without a reason are red', () => {
    writeFileSync(join(root, 'peer.json'), writerSnapshot(z.object({ id: z.number() })));
    const reason = 'the reader moves to a number in the next release, allowed until then';
    const covered = peerChecks({ known: { 'task type-changed id': reason } });
    expect([run(byName(covered, 'violations')), run(byName(covered, 'have a reason'))]).toEqual(['ok', 'ok']);
    const stale = peerChecks({ known: { 'task type-changed id': reason, 'task field-unread x': reason } });
    expect(run(byName(stale, 'have a reason'))).toBe(
      'Error: producer: compatibility (compatible): stale: task field-unread x; without a reason: none',
    );
    const short = peerChecks({ known: { 'task type-changed id': 'short' } });
    expect(run(byName(short, 'have a reason'))).toBe(
      'Error: producer: compatibility (compatible): stale: none; without a reason: task type-changed id',
    );
    const longEnough = peerChecks({ known: { 'task type-changed id': 'short' } }, { minReasonLength: 3 });
    expect(run(byName(longEnough, 'have a reason'))).toBe('ok');
  });

  it('runtime: a writer example is parsed by the real reader schema (with the version in the payload)', () => {
    writeFileSync(
      join(root, 'peer.json'),
      writerSnapshot(z.object({ id: z.string() }), [{ id: 'forbidden' }, { id: 'ok' }]),
    );
    const refined = reader(
      z.object({ id: z.string().refine((value) => value !== 'forbidden', 'forbidden') }),
    );
    const checks = peerChecks(
      { known: { 'task not-proven id': 'refine is checked by the examples in this same check' } },
      {
        snapshot: () => createSnapshot({ reads: [refined] }),
        runtime: [refined],
      },
    );
    const outcome = run(byName(checks, 'violations'));
    expect(outcome).toContain(
      'task example-rejected examples[0] — writer producer → reader here: the reader schema rejected example #1: ',
    );
    expect(outcome).not.toContain('examples[1]');
  });

  it('runtime: our side only writes: the other side examples are not parsed', () => {
    writeFileSync(
      join(root, 'peer.json'),
      serializeSnapshot(
        createSnapshot({
          both: [
            defineContract({
              name: 'task',
              version: '1.0.0',
              schema: z.object({ id: z.string() }),
              examples: [{ id: 'x' }],
            }),
          ],
        }),
      ),
    );
    const strict = reader(z.object({ id: z.string().refine(() => false, 'everything is forbidden') }));
    const writerSide = defineContract({
      name: 'task',
      version: '1.0.0',
      schema: z.object({ id: z.string() }),
    });
    const checks = peerChecks(
      {},
      { snapshot: () => createSnapshot({ writes: [writerSide] }), runtime: [strict] },
    );
    expect(run(byName(checks, 'violations'))).toBe('ok');
  });

  it('runtime: version field null: the example travels without a version', () => {
    // A strict schema: an extra key (the version field named "null") is rejected.
    const plain = defineContract({
      name: 'task',
      version: '1.0.0',
      schema: z.strictObject({ id: z.string() }),
      versionField: null,
    });
    writeFileSync(
      join(root, 'peer.json'),
      serializeSnapshot(
        createSnapshot({
          writes: [
            defineContract({
              name: 'task',
              version: '1.0.0',
              schema: z.object({ id: z.string() }),
              versionField: null,
              examples: [{ id: 'x' }],
            }),
          ],
        }),
      ),
    );
    const checks = peerChecks({}, { snapshot: () => createSnapshot({ reads: [plain] }), runtime: [plain] });
    expect(run(byName(checks, 'violations'))).toBe('ok');
  });

  it('runtime: a contract missing on one of the sides: the examples are not parsed, rather than a TypeError', () => {
    const named = (name: string, examples: unknown[] = []) =>
      defineContract({ name, version: '1.0.0', schema: z.object({ id: z.string() }), examples });
    const rejectAll = defineContract({
      name: 'other',
      version: '1.0.0',
      schema: z.object({ id: z.string().refine(() => false, 'everything is forbidden') }),
    });
    // Present on the other side, absent on ours: the "no contract" comparison violation, and only it.
    writeFileSync(
      join(root, 'peer.json'),
      serializeSnapshot(createSnapshot({ writes: [named('task'), named('other', [{ id: 'x' }])] })),
    );
    const theirsOnly = peerChecks({}, { runtime: [rejectAll] });
    expect(run(byName(theirsOnly, 'violations'))).toBe(
      'Error: producer: compatibility (compatible): 1 violation(s):\n  other contract-missing (root) — the contract exists producer, not here',
    );
    // Present on ours, absent on the other side: the "no contract" comparison violation, without parsing examples.
    writeFileSync(join(root, 'peer.json'), serializeSnapshot(createSnapshot({ writes: [named('task')] })));
    const oursOnly = peerChecks(
      {},
      { snapshot: () => createSnapshot({ reads: [reader(), rejectAll] }), runtime: [rejectAll] },
    );
    const outcome = run(byName(oursOnly, 'violations'));
    expect(outcome).toMatch(
      /^Error: producer: compatibility \(compatible\): 1 violation\(s\):\n {2}other contract-missing /,
    );
    expect(outcome).not.toContain('example-rejected');
  });

  it('runtime: the other side only reads: its examples are not parsed', () => {
    writeFileSync(
      join(root, 'peer.json'),
      serializeSnapshot(
        createSnapshot({
          reads: [
            defineContract({
              name: 'task',
              version: '1.0.0',
              schema: z.object({ id: z.string() }),
              examples: [{ id: 'x' }],
            }),
          ],
        }),
      ),
    );
    const strict = reader(z.object({ id: z.string().refine(() => false, 'everything is forbidden') }));
    const checks = peerChecks(
      { known: { 'task not-proven id': 'refine is checked by the examples in this same check' } },
      { snapshot: () => createSnapshot({ reads: [strict] }), runtime: [strict] },
    );
    // The comparison sees a pair of readers (roles-mismatch), but the reader examples are not parsed.
    expect(run(byName(checks, 'violations'))).toBe(
      'Error: producer: compatibility (compatible): 1 violation(s):\n  task roles-mismatch (root) — role here "reader", producer "reader": nobody writes what the other side reads',
    );
  });

  it('runtime: the example is not an object (the other side snapshot was edited by hand): rejected as is, the version is not attached', () => {
    const document = JSON.parse(writerSnapshot(z.object({}))) as {
      contracts: { task: { examples: unknown[] } };
    };
    document.contracts.task.examples = ['x', null, {}];
    writeFileSync(join(root, 'peer.json'), JSON.stringify(document));
    const loose = reader(z.object({}));
    const outcome = run(
      byName(
        peerChecks({}, { snapshot: () => createSnapshot({ reads: [loose] }), runtime: [loose] }),
        'violations',
      ),
    );
    expect(outcome).toContain('task example-rejected examples[0] — ');
    expect(outcome).toContain('task example-rejected examples[1] — ');
    expect(outcome).not.toContain('examples[2]');
  });

  it('runtime: only also limits example parsing', () => {
    const rejectAll = defineContract({
      name: 'other',
      version: '1.0.0',
      schema: z.object({ id: z.string().refine(() => false, 'everything is forbidden') }),
    });
    writeFileSync(
      join(root, 'peer.json'),
      serializeSnapshot(
        createSnapshot({
          writes: [
            defineContract({ name: 'task', version: '1.0.0', schema: z.object({ id: z.string() }) }),
            defineContract({
              name: 'other',
              version: '1.0.0',
              schema: z.object({ id: z.string() }),
              examples: [{ id: 'x' }],
            }),
          ],
        }),
      ),
    );
    const base = { snapshot: () => createSnapshot({ reads: [reader(), rejectAll] }), runtime: [rejectAll] };
    const known = { 'other not-proven id': 'refine is checked by the examples in this same check' };
    expect(run(byName(peerChecks({ only: [' task '], known }, base), 'violations'))).toBe('ok');
    // Twins: without only and with only where the name is given with spaces, the same example is rejected.
    expect(run(byName(peerChecks({ known }, base), 'violations'))).toContain(
      'other example-rejected examples[0]',
    );
    expect(run(byName(peerChecks({ only: [' task ', ' other '], known }, base), 'violations'))).toContain(
      'other example-rejected examples[0]',
    );
  });

  it('only is passed to the comparison', () => {
    writeFileSync(join(root, 'peer.json'), writerSnapshot(z.object({ id: z.string() })));
    expect(run(byName(peerChecks({ only: ['nope'] }), 'violations'))).toContain(
      'the selection has contracts that exist neither',
    );
  });
});

describe('gateChecks: a change of our side', () => {
  it('previous snapshot not obtained is red; a removed contract is a change violation', () => {
    mkdirSync(join(root, 'old'), { recursive: true });
    const missing = gateChecks(
      options({ previous: { source: { kind: 'file', path: 'old/none.json' } } }),
    ).checks;
    expect(run(byName(missing, 'the previous snapshot is obtained'))).toMatch(
      /^PeerSnapshotUnavailableError: /,
    );
    writeFileSync(
      join(root, 'old', 'snap.json'),
      serializeSnapshot(
        createSnapshot({
          reads: [reader(), defineContract({ name: 'gone', version: '1.0.0', schema: z.object({}) })],
        }),
      ),
    );
    const checks = gateChecks(
      options({ previous: { source: { kind: 'file', path: 'old/snap.json' } } }),
    ).checks;
    expect(run(byName(checks, 'the previous snapshot is obtained'))).toBe('ok');
    expect(run(byName(checks, 'violations'))).toContain('gone contract-missing (root)');
    expect(readFileSync(join(root, 'old', 'snap.json'), 'utf8')).toContain('"gone"');
  });
});
