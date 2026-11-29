// biome-ignore-all lint/suspicious/noTemplateCurlyInString: key templates in the snapshot are written with ${0} substitutions
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { parseFlags } from './cli/parse-flags';
import { compareShapes } from './compare/compare-shapes';
import { compareSnapshots } from './compare/compare-snapshots';
import { compareWire } from './compare/compare-wire';
import { validateAgainstShape } from './compare/validate-against-shape';
import { defineContract } from './runtime/define-contract';
import { regexOf } from './shape/regex-of';
import { sortedCopy } from './shape/sorted-copy';
import { assertShape } from './snapshot/assert-shape';
import { createSnapshot } from './snapshot/create-snapshot';
import { parseSnapshot } from './snapshot/parse-snapshot';
import { serializeSnapshot } from './snapshot/serialize-snapshot';
import { snapshotsEqual } from './snapshot/snapshots-equal';
import { writeSnapshot } from './snapshot/write-snapshot';
import type { ContractSnapshot } from './types/contract-snapshot.type';
import type { Shape } from './types/shape.type';
import type { SnapshotSource } from './types/snapshot-source.type';
import { findWireLiterals } from './typescript/find-wire-literals';
import { shapeFromTypeScript } from './typescript/shape-from-type-script';
import { wireFromTypeScript } from './typescript/wire-from-type-script';
import { wireFromValues } from './wire/wire-from-values';
import { formatDescriptor } from './zod/format-descriptor';
import { shapeFromZod } from './zod/shape-from-zod';

/**
 * External audit claims confirmed on the code: one check per item
 * (the item number is in the name). Unconfirmed items are checked here as
 * a control when possible (for example, slashes inside a pattern).
 */
const dir = mkdtempSync(join(tmpdir(), 'contracts-external-audit-'));
// The built CLI: under jest `require` goes through its loader, which does not load ESM, so real Node is checked.
const MAIN = join(__dirname, '..', 'dist', 'cli', 'main.js');
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
const outcome = (call: () => unknown): string => {
  try {
    call();
    return 'ok';
  } catch (error) {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  }
};
const codes = (result: {
  violations: readonly { code: string; path: string }[];
  unproven?: readonly { code: string; path: string }[];
}) => ({
  violations: result.violations.map((finding) => `${finding.code} ${finding.path}`),
  unproven: (result.unproven ?? []).map((finding) => `${finding.code} ${finding.path}`),
});
const entry: ContractSnapshot = {
  role: 'reader',
  version: '1.0.0',
  versionField: 'contractVersion',
  legacyVersion: null,
  extraFields: 'refused',
  shape: { kind: 'object', fields: {}, unknownKeys: 'strip' },
  wire: {},
  examples: [],
};

describe('external audit: format and zod shape', () => {
  it('1: the service field `_zod` (including with a cycle) in a check description does not go into the format record', () => {
    const check: Record<string, unknown> = { check: 'string_format', format: 'uuid', type: 'string' };
    check._zod = { def: check };
    expect(outcome(() => formatDescriptor(check as never))).toBe('ok');
    expect(formatDescriptor(check as never).format).toBe('uuid');
  });

  it('2, 3, 35: control on the installed zod: every built-in format is known; the expression or the zod version is in the record (since 0.2.0: zod minors have different expressions)', () => {
    const zod = z as unknown as Record<string, unknown>;
    const iso = z.iso as unknown as Record<string, unknown>;
    const made = [
      ...Object.values(zod).filter((value): value is () => unknown => typeof value === 'function'),
      ...Object.values(iso).filter((value): value is () => unknown => typeof value === 'function'),
    ].flatMap((factory) => {
      try {
        const made = factory() as unknown;
        // parseAsync and the like without arguments return a rejected promise: do not leave it unhandled.
        if (made instanceof Promise) {
          made.catch(() => undefined);
        }
        const schema = made as { _zod?: { def?: { check?: unknown; format?: unknown } } };
        return schema?._zod?.def?.check === 'string_format' &&
          schema._zod.def.format !== undefined &&
          (schema._zod.def as { type?: unknown }).type === 'string'
          ? [schema]
          : [];
      } catch {
        return [];
      }
    });
    expect(made.length).toBeGreaterThanOrEqual(25);
    const bad = made
      .map((schema) => ({ format: String(schema._zod?.def?.format), shape: shapeFromZod(schema) }))
      .filter(
        ({ shape }) =>
          shape.kind !== 'string' ||
          (shape.formats ?? []).length !== 1 ||
          !(shape.formats ?? []).every((format) => format.includes('"pattern"') || format.includes('"zod"')),
      )
      .map(({ format }) => format);
    expect(bad).toEqual([]);
  });

  it('5: of two lower bounds the strict one remains (min(5) and gt(5) give only > 5)', () => {
    expect(shapeFromZod(z.number().min(5).pipe(z.number().gt(5)))).toEqual({
      kind: 'number',
      exclusiveMinimum: 5,
    });
    expect(shapeFromZod(z.number().gt(1).gte(2).lt(9).lte(8))).toEqual({
      kind: 'number',
      minimum: 2,
      maximum: 8,
    });
  });

  it('6: an infinite bound is not a bound, and not null in the snapshot', () => {
    expect(shapeFromZod(z.number().lte(Number.POSITIVE_INFINITY).pipe(z.number().gte(1)))).toEqual({
      kind: 'number',
      minimum: 1,
    });
  });

  it('7: coerce.bigint surely accepts bigint', () => {
    expect(shapeFromZod(z.coerce.bigint())).toEqual({
      kind: 'opaque',
      reason: 'coerce',
      upper: { kind: 'unknown' },
      lower: { kind: 'bigint' },
      semantics: 'coerce bigint {"kind":"bigint"}',
    });
  });

  it('10: min(0) is not a constraint: an intersection with the same field without it is not a rejection', () => {
    expect(
      outcome(() =>
        shapeFromZod(z.intersection(z.object({ a: z.string() }), z.object({ a: z.string().min(0) }))),
      ),
    ).toBe('ok');
  });

  it('11: an asynchronous schema is a rejection, not a silent fallback to internal flags', () => {
    const schema = z.object({
      a: z
        .string()
        .optional()
        .refine(async () => true),
    });
    expect(outcome(() => shapeFromZod(schema, 'c'))).toMatch(
      /^ContractDefinitionError: c: an asynchronous schema/,
    );
  });

  it('13: a lazy that builds a new schema every time is a rejection with a hint about recursion', () => {
    const make = (): z.ZodType => z.object({ next: z.lazy(make) });
    expect(outcome(() => shapeFromZod(make(), 'c'))).toContain('recursion through a lazy');
  });

  it('14: lazy without a getter is a contract rejection with a path, not a TypeError', () => {
    expect(outcome(() => shapeFromZod({ _zod: { def: { type: 'lazy' } } }, 'c'))).toBe(
      'ContractDefinitionError: c: lazy without a getter function',
    );
  });

  it('56: contradictory bounds give never', () => {
    expect(shapeFromZod(z.number().min(10).pipe(z.number().max(5)))).toEqual({ kind: 'never' });
    expect(shapeFromZod(z.string().min(5).pipe(z.string().max(3)))).toEqual({ kind: 'never' });
    expect(shapeFromZod(z.number().gt(5).lte(5))).toEqual({ kind: 'never' });
  });
});

describe('external audit: snapshot parsing', () => {
  const doc = (contracts: unknown): string => JSON.stringify({ format: 'contracts-snapshot/2', contracts });
  it.each([
    ['15: enum with repeats', { kind: 'enum', values: ['a', 'a'] }, 'enum with repeated strings'],
    [
      '15: a record key that is an object',
      {
        kind: 'record',
        key: { kind: 'object', fields: {}, unknownKeys: 'strip' },
        value: { kind: 'string' },
      },
      'record key of kind "object"',
    ],
    [
      '16: rest on a strip object',
      { kind: 'object', fields: {}, unknownKeys: 'strip', rest: { kind: 'string' } },
      'rest on an object with policy strip',
    ],
  ] as const)('%s is a rejection', (_name, shape, message) => {
    expect(outcome(() => assertShape(shape, 'peer', ''))).toContain(message);
  });

  it.each([
    [
      '17: an extra field of a wire value',
      { q: { type: 'string', value: 'a', extra: 1 } },
      'unfamiliar fields extra',
    ],
    [
      '17: a value of the wrong kind',
      { q: { type: 'number', value: 'x' } },
      'a value of the wrong kind for type number',
    ],
    [
      '17: a template without arity',
      { q: { type: 'template', value: 'k:${0}' } },
      'a value of the wrong kind for type template',
    ],
  ] as const)('%s is a rejection', (_name, wire, message) => {
    expect(outcome(() => parseSnapshot(doc({ m: { ...entry, wire } }), 'peer'))).toContain(message);
  });

  it('25: an array entry gives "the entry is not an object", not "unknown role"', () => {
    expect(outcome(() => parseSnapshot(doc({ m: [] }), 'peer'))).toContain(
      'contract m: the entry is not an object',
    );
  });

  it('26: an array document: the reason is named', () => {
    expect(outcome(() => parseSnapshot('[]', 'peer'))).toContain(
      'the document is not an object but an array',
    );
  });
});

describe('external audit: writing and building the snapshot', () => {
  const document = createSnapshot({
    reads: [defineContract({ name: 'm', version: '1.0.0', schema: z.object({}) })],
  });

  it('20: the formatter does not start: the OS reason, not "code null"', () => {
    const root = join(dir, 'fmt');
    mkdirSync(join(root, 'node_modules', '.bin'), { recursive: true });
    writeFileSync(join(root, 'node_modules', '.bin', 'biome'), 'not executable');
    chmodSync(join(root, 'node_modules', '.bin', 'biome'), 0o644);
    expect(outcome(() => writeSnapshot('s.json', document, { formatter: 'biome', cwd: root }))).toContain(
      'formatter biome did not start',
    );
  });

  it('21: the formatter deleted the file: a contract rejection, not a raw ENOENT', () => {
    const file = join(dir, 'gone.json');
    expect(outcome(() => writeSnapshot(file, document, { formatter: (path) => unlinkSync(path) }))).toContain(
      'the snapshot cannot be read after the formatter',
    );
  });

  it('22: the snapshot path is a directory: what is wrong is named', () => {
    expect(outcome(() => writeSnapshot(dir, document))).toContain('the snapshot path is a directory');
  });

  it('30, 32: a source entry that did not pass parsing, and a failed source, are a rejection with the contract name', () => {
    const broken: SnapshotSource = {
      name: 'x',
      snapshot: () => ({ ...entry, extraFields: 'maybe' }) as never,
    };
    expect(outcome(() => createSnapshot({ reads: [broken] }))).toMatch(/^ContractDefinitionError: x: /);
    const thrower: SnapshotSource = {
      name: 'y',
      snapshot: () => {
        throw new TypeError('boom');
      },
    };
    expect(outcome(() => createSnapshot({ writes: [thrower] }))).toBe(
      'ContractDefinitionError: y: the snapshot entry (role writer) is not assembled: boom',
    );
  });

  it('31: an empty source name is a rejection', () => {
    expect(outcome(() => createSnapshot({ reads: [{ name: ' ', snapshot: () => entry }] }))).toContain(
      'the contract name is empty',
    );
  });

  it('33: snapshot equality is as in JSON: -0 and 0, undefined and an absent field are the same', () => {
    const base = { format: 'f', contracts: {} };
    expect(snapshotsEqual({ ...base, x: -0 } as never, { ...base, x: 0 } as never)).toBe(true);
    expect(snapshotsEqual({ ...base, x: undefined } as never, base)).toBe(true);
  });

  it('34: a cycle is a clear rejection; in an example, a contract rejection', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(outcome(() => sortedCopy(cyclic))).toBe(
      'TypeError: a circular reference: the value cannot be written as JSON',
    );
    expect(
      outcome(() =>
        defineContract({
          name: 'c',
          version: '1.0.0',
          schema: z.object({ a: z.unknown() }),
          examples: [{ a: cyclic }],
        }),
      ),
    ).toBe('ContractDefinitionError: c (examples[0]): the example does not survive JSON without losses');
  });
});

describe('external audit: comparison', () => {
  it('29: a wire key matching a name from the prototype is an ordinary key', () => {
    expect(
      codes(
        compareWire(
          {},
          { constructor: { type: 'string' as const, value: 'x' } },
          { contract: 'c', mode: 'compatible' },
        ),
      ),
    ).toEqual({
      violations: ['wire-constant-missing wire:constructor'],
      unproven: [],
    });
  });

  it('40: a literal tag (number, boolean) and several tag values on the writer: one variant per value', () => {
    const reader = z.discriminatedUnion('status', [
      z.object({ status: z.literal(200), body: z.string() }),
      z.object({ status: z.literal(400), error: z.string().optional() }),
    ]);
    const writer = z.object({ status: z.union([z.literal(200), z.literal(400)]), body: z.string() });
    expect(
      codes(compareShapes(shapeFromZod(writer), shapeFromZod(reader), { contract: 'c', mode: 'compatible' })),
    ).toEqual({
      violations: [],
      unproven: [],
    });
    const strings = z.discriminatedUnion('t', [
      z.object({ t: z.literal('a'), v: z.string() }),
      z.object({ t: z.literal('b'), v: z.string() }),
    ]);
    expect(
      codes(
        compareShapes(
          shapeFromZod(z.object({ t: z.enum(['a', 'b']), v: z.string() })),
          shapeFromZod(strings),
          { contract: 'c', mode: 'compatible' },
        ),
      ),
    ).toEqual({ violations: [], unproven: [] });
    const flags = z.discriminatedUnion('ok', [
      z.object({ ok: z.literal(true), v: z.string() }),
      z.object({ ok: z.literal(false) }),
    ]);
    expect(
      codes(
        compareShapes(shapeFromZod(z.object({ ok: z.boolean(), v: z.string() })), shapeFromZod(flags), {
          contract: 'c',
          mode: 'compatible',
        }),
      ),
    ).toEqual({ violations: [], unproven: [] });
    // Control: a tag value that the reader does not know is still a violation.
    expect(
      codes(
        compareShapes(
          shapeFromZod(z.object({ status: z.union([z.literal(200), z.literal(500)]), body: z.string() })),
          shapeFromZod(reader),
          {
            contract: 'c',
            mode: 'compatible',
          },
        ),
      ).violations.length,
    ).toBeGreaterThan(0);
  });

  it('41: writer strings against the reader format are checked by its expression; a format with a function is "not proven"', () => {
    const check = (writer: z.ZodType, reader: z.ZodType) =>
      codes(compareShapes(shapeFromZod(writer), shapeFromZod(reader), { contract: 'c', mode: 'compatible' }));
    expect(check(z.enum(['00000000-0000-0000-0000-000000000000']), z.uuid())).toEqual({
      violations: [],
      unproven: [],
    });
    expect(check(z.enum(['https://a.example']), z.url())).toEqual({
      violations: [],
      unproven: ['not-proven '],
    });
  });

  it('53: multiples of fractions without the IEEE 754 error', () => {
    expect(
      codes(
        compareShapes(
          { kind: 'number', multipleOf: 0.3 },
          { kind: 'number', multipleOf: 0.1 },
          { contract: 'c', mode: 'compatible' },
        ),
      ),
    ).toEqual({ violations: [], unproven: [] });
    expect(validateAgainstShape(0.3, { kind: 'number', multipleOf: 0.1 })).toEqual([]);
    expect(
      codes(
        compareShapes(
          { kind: 'literal', value: 0.3 },
          { kind: 'number', multipleOf: 0.1 },
          { contract: 'c', mode: 'compatible' },
        ),
      ),
    ).toEqual({ violations: [], unproven: [] });
  });

  it('53 (the same class): several multipleOf of one schema without the IEEE 754 error', () => {
    expect(shapeFromZod(z.number().multipleOf(0.1).multipleOf(0.3))).toEqual({
      kind: 'number',
      multipleOf: 0.3,
    });
    expect(shapeFromZod(z.number().multipleOf(0.3).multipleOf(0.1))).toEqual({
      kind: 'number',
      multipleOf: 0.3,
    });
  });

  it('version class: the mirror compares parsed versions: 1.2 and 1.2.0 are one', () => {
    const copy = (version: string) =>
      createSnapshot({ both: [defineContract({ name: 'm', version, schema: z.object({ a: z.string() }) })] });
    expect(compareSnapshots(copy('1.2'), copy('1.2.0'), { mode: 'mirror' }).violations).toEqual([]);
    expect(
      compareSnapshots(copy('1.2.0'), copy('1.3.0'), { mode: 'mirror' }).violations.map((f) => f.code),
    ).toEqual(['mirror-difference']);
  });

  it('54: a reader without a version field is a note; a strict one is a violation', () => {
    const writer = createSnapshot({
      writes: [defineContract({ name: 'm', version: '1.0.0', schema: z.object({ a: z.string() }) })],
    });
    const loose = {
      format: writer.format,
      contracts: { m: { ...entry, versionField: null, shape: shapeFromZod(z.object({ a: z.string() })) } },
    };
    const strict = {
      format: writer.format,
      contracts: {
        m: { ...entry, versionField: null, shape: shapeFromZod(z.strictObject({ a: z.string() })) },
      },
    };
    const lax = compareSnapshots(writer, loose);
    expect([lax.ok, lax.notes.map((note) => note.code)]).toEqual([true, ['version-field-mismatch']]);
    // The version field is part of the writer shape: a strict reader will reject it as an extra field.
    expect(codes(compareSnapshots(writer, strict)).violations).toEqual(['field-rejected contractVersion']);
  });

  it('52: control: a pattern with slashes inside parses and checks', () => {
    expect(regexOf('/^\\d{2}\\/\\d{2}$/')?.test('12/34')).toBe(true);
    expect(regexOf('/a/b/i')?.flags).toBe('i');
    expect(outcome(() => assertShape({ kind: 'string', patterns: ['/^https?:\\/\\/x$/'] }, 'peer', ''))).toBe(
      'ok',
    );
  });

  it('55: control: the version field `__proto__` stays a field and arrives', () => {
    const contract = defineContract({
      name: 'p',
      version: '1.0.0',
      schema: z.object({ a: z.string() }),
      versionField: '__proto__',
    });
    const wire = JSON.parse(JSON.stringify(contract.write({ a: 'x' }))) as unknown;
    expect(contract.read(wire).version).toBe('1.0.0');
  });
});

describe('external audit: wire values and TypeScript', () => {
  it('43: a builder with a default parameter or rest is a rejection', () => {
    expect(outcome(() => wireFromValues({ key: (id = 'x') => `k:${id}` }))).toContain(
      'default parameter or rest',
    );
    expect(outcome(() => wireFromValues({ key: (...ids: string[]) => ids.join(':') }))).toContain(
      'default parameter or rest',
    );
  });

  it('44: a builder that failed on the substitutions is a contract rejection', () => {
    expect(outcome(() => wireFromValues({ key: (id: number) => `k:${id.toFixed(0)}` }, 'c'))).toMatch(
      /^ContractDefinitionError: c \(wire:key\): the key builder failed/,
    );
  });

  it('42: the declaration file is not scanned', () => {
    const root = join(dir, 'literals');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'contract.ts'), "export const Q = 'scan-tasks';\n");
    writeFileSync(join(root, 'use.ts'), "queue.add('scan-tasks');\n");
    const scan = findWireLiterals({ root, values: ['scan-tasks'], declaredIn: ['contract.ts'] } as Parameters<
      typeof findWireLiterals
    >[0]);
    expect([scan.files, scan.hits.map((hit) => hit.file)]).toEqual([1, ['use.ts']]);
  });

  it('46: a recursive union is a "recursive type" rejection', () => {
    writeFileSync(join(dir, 'json.ts'), 'export type Json = string | number | Json[];\n');
    expect(outcome(() => shapeFromTypeScript({ file: join(dir, 'json.ts'), type: 'Json' }))).toContain(
      'recursive type',
    );
  });

  it('47, 48: a re-export and a builder function declaration are found', () => {
    writeFileSync(
      join(dir, 'dto.ts'),
      'export interface Dto { a: string }\nexport function lockKey(id: string) { return `lock:${id}`; }\n',
    );
    writeFileSync(join(dir, 'barrel.ts'), "export { Dto, lockKey } from './dto';\n");
    expect(shapeFromTypeScript({ file: join(dir, 'barrel.ts'), type: 'Dto' })).toEqual({
      kind: 'object',
      unknownKeys: 'strip',
      fields: { a: { optional: false, shape: { kind: 'string' } } },
    });
    expect(wireFromTypeScript({ file: join(dir, 'barrel.ts'), names: ['lockKey'] })).toEqual({
      lockKey: { type: 'template', arity: 1, value: 'lock:${0}' },
    });
  });
});

describe('external audit: CLI', () => {
  it('51: `--key=value`', () => {
    expect(parseFlags(['--mode=mirror', '--json'], ['mode'], ['json'])).toEqual({
      mode: 'mirror',
      json: 'true',
    });
    expect(outcome(() => parseFlags(['--mode='], ['mode']))).toContain('has no value');
    expect(outcome(() => parseFlags(['--json=1'], [], ['json']))).toContain('takes no value');
  });

  it('39: control: a snapshot module in ESM (.mjs) is loaded by the built CLI on Node 24', () => {
    const shape: Shape = { kind: 'object', fields: {}, unknownKeys: 'strip' };
    const doc = serializeSnapshot({
      format: 'contracts-snapshot/2',
      contracts: { m: { ...entry, shape } },
    });
    writeFileSync(join(dir, 'snap.mjs'), `export const snapshot = () => (${doc});\n`);
    const run = spawnSync(process.execPath, [MAIN, 'snapshot', '--from', 'snap.mjs', '--out', 'snap.json'], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 30_000,
    });
    expect([run.status, run.stdout, run.stderr]).toEqual([
      0,
      'snapshot written: snap.json (1 contract(s))\n',
      '',
    ]);
    const legacy = (value: string) =>
      createSnapshot({
        reads: [
          defineContract({
            name: 'm',
            version: '1.2.0',
            legacyVersion: value,
            schema: z.object({ a: z.string() }),
          }),
        ],
      });
    expect(compareSnapshots(legacy('1.0'), legacy('1.0.0'), { mode: 'mirror' }).violations).toEqual([]);
    expect(compareSnapshots(legacy('1.0.0'), legacy('1.1.0'), { mode: 'mirror' }).violations.length).toBe(1);
  });
});
