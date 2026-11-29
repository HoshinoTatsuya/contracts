import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { ContractDefinitionError } from '../errors/contract-definition.error';
import { SnapshotFormatError } from '../errors/snapshot-format.error';
import { checkRoutes } from '../routes/check-routes';
import { defineContract } from '../runtime/define-contract';
import { createSnapshot } from '../snapshot/create-snapshot';
import { parseSnapshot } from '../snapshot/parse-snapshot';
import { serializeSnapshot } from '../snapshot/serialize-snapshot';
import { writeSnapshot } from '../snapshot/write-snapshot';
import type { SnapshotDocument } from '../types/snapshot-document.type';
import { applyKnown } from './apply-known';
import { checkEvolution } from './check-evolution';
import { compareSnapshots } from './compare-snapshots';
import { findingKey } from './finding-key';

const task = (
  version: string,
  shape: z.ZodRawShape,
  wire: Record<string, unknown> = { queue: 'tasks' },
  examples: unknown[] = [],
) => defineContract({ name: 'task', version, schema: z.object(shape), wire, examples });
const result = (version = '1.0.0') =>
  defineContract({
    name: 'result',
    version,
    schema: z.object({ ok: z.boolean() }),
    wire: { queue: 'results' },
  });
const keys = (document: {
  violations: readonly { contract: string; code: string; path: string }[];
}): string[] => document.violations.map((finding) => findingKey(finding as never));

describe('snapshot: determinism and format', () => {
  it('the order of contracts and fields does not affect the snapshot text', () => {
    const a = createSnapshot({
      writes: [task('1.0.0', { a: z.string(), b: z.number() })],
      reads: [result()],
    });
    const b = createSnapshot({
      reads: [result()],
      writes: [task('1.0.0', { b: z.number(), a: z.string() })],
    });
    expect(serializeSnapshot(a)).toBe(serializeSnapshot(b));
    expect(serializeSnapshot(a).endsWith('}\n')).toBe(true);
  });

  it('parsing rejects a foreign format, an unknown shape kind, an unknown role', () => {
    const good = JSON.parse(serializeSnapshot(createSnapshot({ writes: [result()] }))) as SnapshotDocument;
    expect(() => parseSnapshot('{', 'x')).toThrow(SnapshotFormatError);
    expect(() => parseSnapshot(JSON.stringify({ ...good, format: 'other/1' }), 'x')).toThrow('format field');
    const badKind = JSON.parse(JSON.stringify(good)) as {
      contracts: { result: { shape: { kind: string }; role: string } };
    };
    badKind.contracts.result.shape.kind = 'mystery';
    expect(() => parseSnapshot(JSON.stringify(badKind), 'x')).toThrow('unknown shape kind');
    badKind.contracts.result.shape.kind = 'object';
    badKind.contracts.result.role = 'owner';
    expect(() => parseSnapshot(JSON.stringify(badKind), 'x')).toThrow('unknown role');
  });

  it('a contract listed twice in the snapshot is a rejection', () => {
    expect(() => createSnapshot({ writes: [result()], reads: [result()] })).toThrow(ContractDefinitionError);
  });

  it('repository formatter: content unchanged means the snapshot is accepted; changed is a rejection; no formatter is a rejection', () => {
    const dir = mkdtempSync(join(tmpdir(), 'contracts-write-'));
    try {
      const document = createSnapshot({ writes: [result()] });
      const reformat = (file: string): void => {
        const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
        writeFileSync(file, JSON.stringify(parsed, null, 4));
      };
      writeSnapshot('a/contracts.snapshot.json', document, { cwd: dir, formatter: reformat });
      expect(readFileSync(join(dir, 'a/contracts.snapshot.json'), 'utf8')).toContain('    "contracts"');
      expect(() =>
        writeSnapshot('b.json', document, {
          cwd: dir,
          formatter: (file) => writeFileSync(file, readFileSync(file, 'utf8').replace('results', 'other')),
        }),
      ).toThrow('the formatter changed the snapshot content');
      expect(() => writeSnapshot('c.json', document, { cwd: dir, formatter: 'prettier' })).toThrow(
        'is not found',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('comparing the snapshots of two sides', () => {
  const writer = (contract: ReturnType<typeof task>) => createSnapshot({ writes: [contract] });
  const reader = (contract: ReturnType<typeof task>) => createSnapshot({ reads: [contract] });
  const base = { id: z.string() };

  it('compatible in both role directions; mirror mode does not look at roles', () => {
    const next = task('1.1.0', { ...base, trace: z.string().optional() });
    expect(compareSnapshots(writer(next), reader(task('1.0.0', base))).ok).toBe(true);
    expect(compareSnapshots(reader(task('1.0.0', base)), writer(next)).ok).toBe(true);
    expect(keys(compareSnapshots(writer(next), reader(task('1.0.0', base)), { mode: 'mirror' }))).toEqual([
      'task mirror-difference (root)',
      'task mirror-difference trace',
    ]);
  });

  it('a contract on one side only, roles without a pair, different majors and the version field are violations', () => {
    expect(keys(compareSnapshots(createSnapshot({ writes: [result()] }), createSnapshot({})))).toEqual([
      'result contract-missing (root)',
    ]);
    expect(keys(compareSnapshots(reader(task('1.0.0', base)), reader(task('1.0.0', base))))).toEqual([
      'task roles-mismatch (root)',
    ]);
    expect(keys(compareSnapshots(writer(task('2.0.0', base)), reader(task('1.0.0', base))))).toEqual([
      'task major-mismatch (root)',
    ]);
    const other = createSnapshot({
      reads: [
        defineContract({
          name: 'task',
          version: '1.0.0',
          schema: z.object(base),
          versionField: 'v',
          wire: { queue: 'tasks' },
        }),
      ],
    });
    expect(keys(compareSnapshots(writer(task('1.0.0', base)), other))).toEqual([
      'task version-field-mismatch (root)',
    ]);
  });

  it('wire value: another key name is a violation, a new value is a note', () => {
    const renamed = compareSnapshots(
      writer(task('1.0.0', base, { queue: 'tasks-v2' })),
      reader(task('1.0.0', base)),
    );
    expect(keys(renamed)).toEqual(['task wire-constant-changed wire:queue']);
    const added = compareSnapshots(
      writer(task('1.0.0', base, { queue: 'tasks', dlq: 'tasks-dlq' })),
      reader(task('1.0.0', base)),
    );
    expect([added.ok, added.notes.map((finding) => finding.code)]).toEqual([true, ['wire-constant-unknown']]);
  });

  it('writer examples are checked by the reader shape', () => {
    const loose = task('1.0.0', { id: z.string(), port: z.number().optional() }, { queue: 'tasks' }, [
      { id: 'a', port: 70000 },
    ]);
    const strict = task('1.0.0', { id: z.string(), port: z.number().max(65535).optional() });
    expect(keys(compareSnapshots(writer(loose), reader(strict)))).toEqual([
      'task constraint-narrowed port',
      'task example-rejected port',
    ]);
  });

  it('known divergences: an allowed one is removed, a stale one and one without a reason are visible', () => {
    const verdict = compareSnapshots(
      writer(task('1.0.0', base, { queue: 'x' })),
      reader(task('1.0.0', base)),
    );
    const outcome = applyKnown(verdict, {
      'task wire-constant-changed wire:queue':
        'the queue is renamed, the reader moves over in the next release',
      'task field-required-missing id': 'fixed long ago, the entry remained because the author forgot it',
      'task type-changed id': 'short',
    });
    expect(outcome.verdict.violations).toEqual([]);
    expect(outcome.stale).toEqual(['task field-required-missing id', 'task type-changed id']);
    expect(outcome.unexplained).toEqual(['task type-changed id']);
  });
});

describe('a change of our own contract against the previous snapshot', () => {
  const base = { id: z.string() };
  const side = (contract: ReturnType<typeof task>, role: 'writes' | 'reads') =>
    createSnapshot({ [role]: [contract] });

  it('writer: a removed required field breaks the reader of the previous version', () => {
    const verdict = checkEvolution(side(task('1.0.0', base), 'writes'), side(task('1.1.0', {}), 'writes'));
    expect(keys(verdict)).toEqual(['task field-required-missing id']);
  });

  it('reader: a new required field breaks the writer of the previous version; on the writer the same field does not', () => {
    const next = task('1.1.0', { ...base, host: z.string() });
    expect(keys(checkEvolution(side(task('1.0.0', base), 'reads'), side(next, 'reads')))).toEqual([
      'task field-required-missing host',
    ]);
    expect(keys(checkEvolution(side(task('1.0.0', base), 'writes'), side(next, 'writes')))).toEqual([]);
  });

  it('the shape changed, the version is the same; the version went down; the contract is removed; a value disappeared', () => {
    expect(
      keys(
        checkEvolution(
          side(task('1.0.0', base), 'writes'),
          side(task('1.0.0', { ...base, x: z.string().optional() }), 'writes'),
        ),
      ),
    ).toEqual(['task version-not-bumped (root)']);
    expect(
      keys(checkEvolution(side(task('1.2.0', base), 'writes'), side(task('1.1.0', base), 'writes'))),
    ).toEqual(['task version-decreased (root)']);
    expect(keys(checkEvolution(side(task('1.0.0', base), 'writes'), createSnapshot({})))).toEqual([
      'task contract-missing (root)',
    ]);
    expect(
      keys(checkEvolution(side(task('1.0.0', base), 'writes'), side(task('1.1.0', base, {}), 'writes'))),
    ).toEqual(['task wire-constant-missing wire:queue']);
  });

  it('the major is bumped: the shape is not compared, a note remains', () => {
    const verdict = checkEvolution(side(task('1.0.0', base), 'writes'), side(task('2.0.0', {}), 'writes'));
    expect([verdict.ok, verdict.notes.map((finding) => finding.code)]).toEqual([true, ['major-mismatch']]);
  });
});

describe('routes ↔ handlers', () => {
  it('no handler, two handlers, a foreign handler, stale allowances', () => {
    const verdict = checkRoutes({
      declared: ['a', 'b', 'c', 'd'],
      handled: ['a', 'b', 'b', 'x', 'foreign', 'd'],
      unhandled: { c: 'served by another process of the same service', d: 'stale', z: 'no route' },
      foreign: { foreign: 'a foreign contract', gone: 'there is no handler any more' },
    });
    expect(keys(verdict)).toEqual([
      'b route-duplicated (root)',
      'd route-unhandled (root)',
      'gone route-undeclared (root)',
      'x route-undeclared (root)',
      'z route-unhandled (root)',
    ]);
    expect(checkRoutes({ declared: ['a'], handled: ['a'] }).ok).toBe(true);
    expect(keys(checkRoutes({ declared: ['a'], handled: [] }))).toEqual(['a route-unhandled (root)']);
  });
});
