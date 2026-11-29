import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { gateChecks } from '../jest/gate-checks';
import { defineContract } from '../runtime/define-contract';
import { createSnapshot } from '../snapshot/create-snapshot';
import { serializeSnapshot } from '../snapshot/serialize-snapshot';
import type { ContractDefinition } from '../types/contract-definition.type';
import type { ZodLike } from '../types/zod-like.type';
import { compareSnapshots } from './compare-snapshots';

/**
 * The comparison verdict against the FACT: the writer's `write()` → JSON → the reader's `read()`.
 * "Compatible" with a rejected fact is a false green, the very thing
 * the library exists for.
 *
 * - the version field is part of the payload: a strict reader, a typed
 *   `catchall`, a record root and its own field with the same name of another type
 *   reject it: this is a violation, not a note;
 * - a field that accepts `undefined` (zod 4.4+: `z.unknown()`, `z.any()`,
 *   a union with `z.undefined()`): the writer may put `undefined`,
 *   over JSON it disappears, and the reader requires it;
 * - an object `refine` with `path` does not make a field required in the `upper` bound.
 */
type Definition = Omit<ContractDefinition<ZodLike, undefined>, 'name' | 'version'> & {
  readonly version?: string;
};

const verdictOf = (
  writer: Definition,
  reader: Definition,
  data: unknown,
  mode: 'compatible' | 'aligned' = 'compatible',
) => {
  const W = defineContract({ name: 'c', version: '1.0.0', ...writer });
  const R = defineContract({ name: 'c', version: '1.0.0', ...reader });
  const verdict = compareSnapshots(
    { format: 'contracts-snapshot/2', contracts: { c: W.snapshot('writer') } },
    { format: 'contracts-snapshot/2', contracts: { c: R.snapshot('reader') } },
    { mode },
  );
  let fact: string;
  try {
    R.read(JSON.parse(JSON.stringify(W.write(data as never))));
    fact = 'accepted';
  } catch {
    fact = 'rejected';
  }
  const outcome =
    verdict.violations.length > 0 ? 'violation' : verdict.unproven.length > 0 ? 'not proven' : 'compatible';
  return {
    outcome,
    fact,
    codes: [...verdict.violations, ...verdict.unproven].map((finding) => `${finding.code} ${finding.path}`),
  };
};

describe('the writer version field is part of its shape (versionField × legacy × reader policy)', () => {
  const object = z.object({ a: z.number() });
  const rows: Array<[string, Definition, Definition, string, string]> = [
    [
      'reader without a version, a record root of numbers',
      { schema: object },
      { versionField: null, schema: z.record(z.string(), z.number()) },
      'violation',
      'rejected',
    ],
    [
      'reader without a version, catchall of numbers',
      { schema: object },
      { versionField: null, schema: object.catchall(z.number()) },
      'violation',
      'rejected',
    ],
    [
      'reader without a version, its own contractVersion: number',
      { schema: object },
      { versionField: null, schema: z.object({ a: z.number(), contractVersion: z.number().optional() }) },
      'violation',
      'rejected',
    ],
    [
      'its own field v + legacy, strict reader',
      { versionField: 'v', schema: object },
      { legacyVersion: '1.0.0', schema: z.strictObject({ a: z.number() }) },
      'violation',
      'rejected',
    ],
    [
      'its own field v + legacy, catchall of numbers',
      { versionField: 'v', schema: object },
      { legacyVersion: '1.0.0', schema: object.catchall(z.number()) },
      'violation',
      'rejected',
    ],
    [
      'reader without a version, strict',
      { schema: object },
      { versionField: null, schema: z.strictObject({ a: z.number() }) },
      'violation',
      'rejected',
    ],
    [
      'control: one version field, strict reader',
      { schema: object },
      { schema: z.strictObject({ a: z.number() }) },
      'compatible',
      'accepted',
    ],
    [
      'control: reader without a version, drops the extra',
      { schema: object },
      { versionField: null, schema: object },
      'compatible',
      'accepted',
    ],
    [
      'control: its own field v + legacy, a dropping reader',
      { versionField: 'v', schema: object },
      { legacyVersion: '1.0.0', schema: object },
      'compatible',
      'accepted',
    ],
    [
      'control: reader without a version, catchall of strings',
      { schema: object },
      { versionField: null, schema: object.catchall(z.string()) },
      'compatible',
      'accepted',
    ],
    [
      'control: writer without a version, reader with legacy',
      { versionField: null, schema: object },
      { legacyVersion: '1.0.0', schema: z.strictObject({ a: z.number() }) },
      'compatible',
      'accepted',
    ],
  ];
  it.each(rows)('%s', (_name, writer, reader, outcome, fact) => {
    const result = verdictOf(writer, reader, { a: 1 });
    expect([result.outcome, result.fact]).toEqual([outcome, fact]);
  });

  it('writer examples are checked together with its version field', () => {
    const W = defineContract({
      name: 'c',
      version: '1.0.0',
      versionField: 'v',
      schema: z.object({ a: z.number() }),
      examples: [{ a: 1 }],
    });
    const R = defineContract({
      name: 'c',
      version: '1.0.0',
      legacyVersion: '1.0.0',
      schema: z.strictObject({ a: z.number() }),
    });
    const verdict = compareSnapshots(
      { format: 'contracts-snapshot/2', contracts: { c: W.snapshot('writer') } },
      { format: 'contracts-snapshot/2', contracts: { c: R.snapshot('reader') } },
    );
    expect(verdict.violations.map((finding) => `${finding.code} ${finding.path}`).sort()).toEqual([
      'example-rejected v',
      'field-rejected v',
    ]);
  });

  it('the runtime gate substitutes the WRITER version field: a strict reader rejects the example', () => {
    const dir = mkdtempSync(join(tmpdir(), 'contracts-version-gate-'));
    try {
      const W = defineContract({
        name: 'c',
        version: '1.0.0',
        versionField: 'v',
        schema: z.object({ a: z.number() }),
        examples: [{ a: 1 }],
      });
      const R = defineContract({
        name: 'c',
        version: '1.0.0',
        legacyVersion: '1.0.0',
        schema: z.strictObject({ a: z.number() }),
      });
      writeFileSync(join(dir, 'peer.json'), serializeSnapshot(createSnapshot({ writes: [W] })));
      const snapshot = () => createSnapshot({ reads: [R] });
      writeFileSync(join(dir, 'mine.json'), serializeSnapshot(snapshot()));
      const { checks } = gateChecks({
        root: dir,
        snapshot,
        committed: 'mine.json',
        minContracts: 1,
        runtime: [R],
        peers: [{ name: 'p', source: { kind: 'file', path: 'peer.json' } }],
      });
      const failed = checks.flatMap((check) => {
        try {
          check.run();
          return [];
        } catch (error) {
          return [`${check.name} :: ${(error as Error).message}`];
        }
      });
      expect(failed).toHaveLength(1);
      expect(failed[0]).toMatch(/no violations outside the known divergences/);
      expect(failed[0]).toMatch(/example-rejected examples\[0\].*Unrecognized key: "v"/s);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('a field that accepts undefined is optional on the wire (zod 4.4+)', () => {
  it.each([
    ['z.unknown()', z.unknown()],
    ['z.any()', z.any()],
    ['union with z.undefined()', z.union([z.string(), z.undefined()])],
  ])('%s on both sides: a field-may-be-missing violation, the fact is a rejection', (_name, field) => {
    const schema = z.object({ id: z.string(), meta: field });
    const result = verdictOf({ schema }, { schema }, { id: 'x', meta: undefined });
    expect(result).toEqual({ outcome: 'violation', fact: 'rejected', codes: ['field-may-be-missing meta'] });
  });

  it('control: .optional() on both sides is compatible', () => {
    const schema = z.object({ id: z.string(), meta: z.unknown().optional() });
    expect(verdictOf({ schema }, { schema }, { id: 'x', meta: undefined })).toEqual({
      outcome: 'compatible',
      fact: 'accepted',
      codes: [],
    });
  });

  it('a record with a finite key set and an unknown value: the verdict agrees with the fact', () => {
    const schema = z.object({ m: z.record(z.enum(['a']), z.unknown()) });
    const result = verdictOf({ schema }, { schema }, { m: { a: undefined } });
    // zod accepts a record without a key whose value accepts undefined, and the comparison knows it.
    expect([result.outcome, result.fact]).toEqual(['compatible', 'accepted']);
  });
});

describe('an object refine with path does not make a field required in upper', () => {
  it('"at least one of a/b" with path b on the writer against a reader requiring b', () => {
    const writer = z
      .object({ a: z.string().optional(), b: z.string().optional() })
      .refine((value) => value.a !== undefined || value.b !== undefined, { path: ['b'] });
    const result = verdictOf(
      { versionField: null, schema: writer },
      { versionField: null, schema: z.object({ a: z.string().optional(), b: z.string() }) },
      { a: 'x' },
    );
    expect(result).toEqual({ outcome: 'violation', fact: 'rejected', codes: ['field-may-be-missing b'] });
  });

  it('control: refine without path and a required field: requiredness as before', () => {
    const writer = z.object({ a: z.string(), b: z.string().optional() }).refine(() => true);
    const result = verdictOf(
      { versionField: null, schema: writer },
      { versionField: null, schema: z.object({ a: z.string() }) },
      { a: 'x' },
    );
    expect([result.outcome, result.fact]).toEqual(['compatible', 'accepted']);
  });
});
