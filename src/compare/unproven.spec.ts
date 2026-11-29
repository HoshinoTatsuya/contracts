import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { runCli } from '../cli/run-cli';
import { defineContract } from '../runtime/define-contract';
import { createSnapshot } from '../snapshot/create-snapshot';
import { serializeSnapshot } from '../snapshot/serialize-snapshot';
import { applyKnown } from './apply-known';
import { checkEvolution } from './check-evolution';
import { compareSnapshots } from './compare-snapshots';
import { formatVerdict } from './format-verdict';

/**
 * "Not proven" is the third outcome of a comparison: neither a violation nor "compatible".
 * Red by default, addressed by known divergences, the CLI has its own exit
 * code; in a change of our own side the same opaque node is a note.
 */
const trimmed = (version: string) =>
  defineContract({
    name: 'm',
    version,
    schema: z.object({ id: z.string().transform((value) => value.trim()) }),
  });
const plain = defineContract({ name: 'm', version: '1.0.0', schema: z.object({ id: z.string() }) });

describe('not proven', () => {
  it('a reader transform: neither a violation nor "compatible"', () => {
    const verdict = compareSnapshots(
      createSnapshot({ writes: [plain] }),
      createSnapshot({ reads: [trimmed('1.0.0')] }),
    );
    expect({
      ok: verdict.ok,
      violations: verdict.violations.length,
      unproven: verdict.unproven.map((finding) => `${finding.code} ${finding.path}`),
    }).toEqual({ ok: false, violations: 0, unproven: ['not-proven id'] });
    expect(formatVerdict(verdict, 'comparison')).toContain('1 NOT PROVEN');
  });

  it('coerce and catch on the reader are "not proven", neither a violation nor "compatible"', () => {
    const pair = (reader: z.ZodType) => {
      const verdict = compareSnapshots(
        createSnapshot({
          writes: [defineContract({ name: 'm', version: '1.0.0', schema: z.object({ id: z.string() }) })],
        }),
        createSnapshot({
          reads: [defineContract({ name: 'm', version: '1.0.0', schema: z.object({ id: reader }) })],
        }),
      );
      return [verdict.violations.length, verdict.unproven.map((finding) => finding.path)];
    };
    // coerce will accept '5', not 'abc'; catch accepts everything but silently replaces a string with zero.
    expect(pair(z.coerce.number())).toEqual([0, ['id']]);
    expect(pair(z.number().catch(0))).toEqual([0, ['id']]);
  });

  it('a mirror of identical copies with transform is "not proven": one record does not mean one function', () => {
    const verdict = compareSnapshots(
      createSnapshot({ both: [trimmed('1.0.0')] }),
      createSnapshot({ both: [trimmed('1.0.0')] }),
      {
        mode: 'mirror',
      },
    );
    expect([verdict.violations.length, verdict.unproven.map((finding) => finding.path)]).toEqual([0, ['id']]);
  });

  it('a known divergence addresses "not proven"', () => {
    const verdict = compareSnapshots(
      createSnapshot({ writes: [plain] }),
      createSnapshot({ reads: [trimmed('1.0.0')] }),
    );
    const outcome = applyKnown(verdict, {
      'm not-proven id': 'the reader only trims spaces, there is no rejection in transform',
    });
    expect({ ok: outcome.verdict.ok, stale: outcome.stale }).toEqual({ ok: true, stale: [] });
  });

  it('a change of our own side: the same transform in both versions is a note, not "not proven"', () => {
    const verdict = checkEvolution(
      createSnapshot({ reads: [trimmed('1.0.0')] }),
      createSnapshot({ reads: [trimmed('1.1.0')] }),
    );
    expect({
      unproven: verdict.unproven.length,
      notes: verdict.notes.filter((note) => note.code === 'not-proven').map((note) => note.path),
    }).toEqual({ unproven: 0, notes: ['id'] });
  });

  it('a change of our own side: a transform appeared: "not proven"', () => {
    const verdict = checkEvolution(
      createSnapshot({ reads: [plain] }),
      createSnapshot({ reads: [trimmed('1.1.0')] }),
    );
    expect(verdict.unproven.map((finding) => finding.path)).toEqual(['id']);
  });

  it('CLI: only "not proven" gives code 3, violations give code 1', () => {
    const dir = mkdtempSync(join(tmpdir(), 'contracts-unproven-'));
    try {
      writeFileSync(join(dir, 'w.json'), serializeSnapshot(createSnapshot({ writes: [plain] })));
      writeFileSync(join(dir, 'r.json'), serializeSnapshot(createSnapshot({ reads: [trimmed('1.0.0')] })));
      const strict = defineContract({ name: 'm', version: '1.0.0', schema: z.object({ id: z.number() }) });
      writeFileSync(join(dir, 'n.json'), serializeSnapshot(createSnapshot({ reads: [strict] })));
      const io = { cwd: dir, stdout: () => undefined, stderr: () => undefined };
      expect(runCli(['check', '--mine', 'w.json', '--peer', 'r.json'], io)).toBe(3);
      expect(runCli(['check', '--mine', 'w.json', '--peer', 'n.json'], io)).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
