import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { defineContract } from '../runtime/define-contract';
import { createSnapshot } from '../snapshot/create-snapshot';
import type { Verdict } from '../types/verdict.type';
import { typeScriptContract } from '../typescript/type-script-contract';
import { applyKnown } from './apply-known';
import { checkEvolution } from './check-evolution';
import { compareSnapshots } from './compare-snapshots';

/**
 * The WRITER policy is part of the contract: a writer with `unknownFields: 'keep'` and
 * a TypeScript type writer put fields outside the shape on the wire, a writer with
 * a `legacyVersion` reader may omit the version. A snapshot without this
 * answered "compatible" where a strict reader rejects every message.
 */
const dir = mkdtempSync(join(tmpdir(), 'contracts-policy-spec-'));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
const file = join(dir, 'job.ts');
writeFileSync(file, 'export interface IJob { a: string }\n');

const red = (verdict: Verdict): boolean =>
  verdict.violations.length + ((verdict as { unproven?: readonly unknown[] }).unproven?.length ?? 0) > 0;
const codes = (verdict: Verdict): string[] =>
  [...verdict.violations, ...((verdict as { unproven?: Verdict['violations'] }).unproven ?? [])]
    .map((finding) => `${finding.code} ${finding.path}`)
    .sort();
const strictReader = defineContract({
  name: 'm',
  version: '1.0.0',
  schema: z.strictObject({ a: z.string() }),
});

describe('writer policy in the snapshot', () => {
  it('a writer with unknownFields: keep against a strict reader is red', () => {
    const writer = defineContract({
      name: 'm',
      version: '1.0.0',
      schema: z.object({ a: z.string() }),
      unknownFields: 'keep',
    });
    expect(() =>
      strictReader.read(JSON.parse(JSON.stringify(writer.write({ a: 'x', extra: 1 } as { a: string })))),
    ).toThrow();
    const verdict = compareSnapshots(
      createSnapshot({ writes: [writer] }),
      createSnapshot({ reads: [strictReader] }),
    );
    expect(codes(verdict)).toEqual(['open-to-strict {*}']);
  });

  it('a TypeScript type writer against a strict reader is red', () => {
    const writer = typeScriptContract({
      name: 'm',
      version: '1.0.0',
      file,
      type: 'IJob',
      versionField: 'contractVersion',
    });
    const verdict = compareSnapshots(
      createSnapshot({ writes: [writer] }),
      createSnapshot({ reads: [strictReader] }),
    );
    expect(codes(verdict)).toEqual(['open-to-strict {*}']);
  });

  it('a TypeScript type writer against an optional reader field is "not proven": the name may come with any value', () => {
    const writer = typeScriptContract({
      name: 'm',
      version: '1.0.0',
      file,
      type: 'IJob',
      versionField: 'contractVersion',
    });
    const reader = defineContract({
      name: 'm',
      version: '1.0.0',
      schema: z.object({ a: z.string(), b: z.string().optional() }),
    });
    const verdict = compareSnapshots(
      createSnapshot({ writes: [writer] }),
      createSnapshot({ reads: [reader] }),
    );
    expect(codes(verdict)).toEqual(['not-proven b']);
  });

  it('a strip writer against a strict reader is green: write() rejects the extra', () => {
    const writer = defineContract({ name: 'm', version: '1.0.0', schema: z.object({ a: z.string() }) });
    expect(() => writer.write({ a: 'x', extra: 1 } as { a: string })).toThrow();
    const verdict = compareSnapshots(
      createSnapshot({ writes: [writer] }),
      createSnapshot({ reads: [strictReader] }),
    );
    expect(red(verdict)).toBe(false);
  });

  it('mirror: the writer policy diverged: a violation', () => {
    const a = defineContract({
      name: 'm',
      version: '1.0.0',
      schema: z.object({ a: z.string() }),
      unknownFields: 'keep',
    });
    const b = defineContract({ name: 'm', version: '1.0.0', schema: z.object({ a: z.string() }) });
    const verdict = compareSnapshots(createSnapshot({ writes: [a] }), createSnapshot({ writes: [b] }), {
      mode: 'mirror',
    });
    expect(red(verdict)).toBe(true);
  });

  it('a writer without a version and a reader with legacyVersion are compatible; without legacyVersion it is red', () => {
    const writer = typeScriptContract({ name: 'm', version: '1.0.0', file, type: 'IJob' });
    const tolerant = defineContract({
      name: 'm',
      version: '1.0.0',
      schema: z.object({ a: z.string() }),
      legacyVersion: '1.0.0',
    });
    const strict = defineContract({ name: 'm', version: '1.0.0', schema: z.object({ a: z.string() }) });
    expect(tolerant.read({ a: 'x' }).version).toBe('1.0.0');
    expect(() => strict.read({ a: 'x' })).toThrow();
    expect(
      red(compareSnapshots(createSnapshot({ writes: [writer] }), createSnapshot({ reads: [tolerant] }))),
    ).toBe(false);
    expect(
      red(compareSnapshots(createSnapshot({ writes: [writer] }), createSnapshot({ reads: [strict] }))),
    ).toBe(true);
  });

  it('mirror: legacyVersion diverged: a violation', () => {
    const a = defineContract({
      name: 'm',
      version: '1.0.0',
      schema: z.object({ a: z.string() }),
      legacyVersion: '1.0.0',
    });
    const b = defineContract({ name: 'm', version: '1.0.0', schema: z.object({ a: z.string() }) });
    expect(
      red(
        compareSnapshots(createSnapshot({ reads: [a] }), createSnapshot({ reads: [b] }), { mode: 'mirror' }),
      ),
    ).toBe(true);
  });

  it('change: the reader removed legacyVersion: previous writers without a version will be rejected', () => {
    const before = defineContract({
      name: 'm',
      version: '1.0.0',
      schema: z.object({ a: z.string() }),
      legacyVersion: '1.0.0',
    });
    const after = defineContract({ name: 'm', version: '1.1.0', schema: z.object({ a: z.string() }) });
    expect(red(checkEvolution(createSnapshot({ reads: [before] }), createSnapshot({ reads: [after] })))).toBe(
      true,
    );
  });

  it('change: version 1.2 and 1.2.0 are the same version, the shape changed: version-not-bumped', () => {
    const before = defineContract({ name: 'm', version: '1.2', schema: z.object({ a: z.string() }) });
    const after = defineContract({
      name: 'm',
      version: '1.2.0',
      schema: z.object({ a: z.string(), b: z.string().optional() }),
    });
    expect(
      codes(checkEvolution(createSnapshot({ writes: [before] }), createSnapshot({ writes: [after] }))),
    ).toContain('version-not-bumped ');
  });

  it('aligned: a declared open writer against a strip reader is a violation (the field sets must match)', () => {
    const writer = defineContract({ name: 'm', version: '1.0.0', schema: z.looseObject({ a: z.string() }) });
    const reader = defineContract({ name: 'm', version: '1.0.0', schema: z.object({ a: z.string() }) });
    expect(
      red(
        compareSnapshots(createSnapshot({ writes: [writer] }), createSnapshot({ reads: [reader] }), {
          mode: 'aligned',
        }),
      ),
    ).toBe(true);
  });

  it('a known divergence may address a note (the README example does not go stale)', () => {
    const writer = defineContract({
      name: 'm',
      version: '1.0.0',
      schema: z.object({ a: z.string(), trace: z.string().optional() }),
    });
    const reader = defineContract({ name: 'm', version: '1.0.0', schema: z.object({ a: z.string() }) });
    const verdict = compareSnapshots(
      createSnapshot({ writes: [writer] }),
      createSnapshot({ reads: [reader] }),
    );
    expect(verdict.notes.map((note) => note.code)).toEqual(['field-unread']);
    const outcome = applyKnown(verdict, {
      'm field-unread trace': 'the reader will start reading trace in 1.4, until then it drops it',
    });
    expect({ stale: outcome.stale, notes: outcome.verdict.notes.length }).toEqual({ stale: [], notes: 0 });
  });

  it('only without matches is not "compatible"', () => {
    const writer = defineContract({ name: 'm', version: '1.0.0', schema: z.object({ a: z.string() }) });
    const reader = defineContract({ name: 'm', version: '1.0.0', schema: z.object({ a: z.number() }) });
    let verdict: Verdict | undefined;
    try {
      verdict = compareSnapshots(createSnapshot({ writes: [writer] }), createSnapshot({ reads: [reader] }), {
        only: ['mm'],
      });
    } catch {
      verdict = undefined;
    }
    expect(verdict === undefined || red(verdict)).toBe(true);
  });
});
