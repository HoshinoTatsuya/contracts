import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { loadSnapshotModule } from './cli/load-snapshot-module';
import { parseFlags } from './cli/parse-flags';
import { CONTRACT_FORMAT } from './constants/contract-format.constant';
import { FINDING_CODE } from './constants/finding-code.constant';
import { deepFreeze } from './deep-freeze';
import { ContractDefinitionError } from './errors/contract-definition.error';
import { ContractPayloadError } from './errors/contract-payload.error';
import { ContractVersionError } from './errors/contract-version.error';
import { ShapeComparisonError } from './errors/shape-comparison.error';
import { quoteCmdArgument } from './process/quote-cmd-argument';
import { checkRoutes } from './routes/check-routes';
import { defineContract } from './runtime/define-contract';
import { findUnknownFields } from './runtime/find-unknown-fields';
import { isPlainObject } from './runtime/is-plain-object';
import { issuePath } from './runtime/issue-path';
import { mergeUnknownFields } from './runtime/merge-unknown-fields';
import { notifyObserver } from './runtime/notify-observer';
import { createSnapshot } from './snapshot/create-snapshot';
import { parseSnapshot } from './snapshot/parse-snapshot';
import { serializeSnapshot } from './snapshot/serialize-snapshot';
import type { ContractSnapshot } from './types/contract-snapshot.type';
import { compareVersions } from './version/compare-versions';
import { parseVersion } from './version/parse-version';

/**
 * A "golden" table of the edges of small parts: the exact text of every rejection (the label,
 * the path, comma-separated listing), allowed values next to forbidden ones
 * (twins), ceiling bounds. The expectations were written from the built package and
 * read by eye.
 */
const outcome = (run: () => unknown): unknown => {
  try {
    return run();
  } catch (error) {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  }
};

describe('snapshot parsing: document, entry, wire value', () => {
  const base = JSON.parse(
    serializeSnapshot(
      createSnapshot({ reads: [defineContract({ name: 'm', version: '1.0.0', schema: z.object({}) })] }),
    ),
  ) as { format: string; contracts: { m: Record<string, unknown> } };
  const doc = (patch: Record<string, unknown>): string =>
    JSON.stringify({ ...base, contracts: { m: { ...base.contracts.m, ...patch } } });
  const prefix = 'SnapshotFormatError: peer: not a contracts snapshot:';

  it.each<readonly [string, string, string]>([
    ['string document', '"str"', `${prefix} the document is not an object but string`],
    [
      'contracts: null',
      JSON.stringify({ format: base.format, contracts: null }),
      `${prefix} no contracts dictionary`,
    ],
    ['two unfamiliar entry keys', doc({ x: 1, y: 2 }), `${prefix} contract m: unfamiliar entry keys: x, y`],
    ['wire is a string', doc({ wire: 'str' }), `${prefix} contract m: wire is not a dictionary`],
    [
      'value type is a prototype property',
      doc({ wire: { q: { type: 'toString' } } }),
      `${prefix} contract m: wire q: unknown type "toString"`,
    ],
    [
      'value type is an array with a string',
      doc({ wire: { q: { type: ['string'], value: 'x' } } }),
      `${prefix} contract m: wire q: unknown type ["string"]`,
    ],
    [
      'two unfamiliar value fields',
      doc({ wire: { q: { type: 'null', a: 1, b: 2 } } }),
      `${prefix} contract m: wire q: unfamiliar fields a, b`,
    ],
    [
      'number with a boolean value',
      doc({ wire: { q: { type: 'number', value: true } } }),
      `${prefix} contract m: wire q: a value of the wrong kind for type number`,
    ],
  ])('%s', (_name, text, expected) => {
    expect(outcome(() => parseSnapshot(text, 'peer'))).toBe(expected);
  });

  it('createSnapshot: a non-string name, a repeat, a source own rejection passes as is', () => {
    const entry = base.contracts.m as unknown as ContractSnapshot;
    expect(
      outcome(() => createSnapshot({ reads: [{ name: 1 as unknown as string, snapshot: () => entry }] })),
    ).toBe('ContractDefinitionError: snapshot: the contract name is empty or not a string: 1');
    expect(
      outcome(() =>
        createSnapshot({
          reads: [
            { name: 'm', snapshot: () => entry },
            { name: 'm', snapshot: () => entry },
          ],
        }),
      ),
    ).toBe('ContractDefinitionError: m: the contract is listed in the snapshot twice');
    expect(
      outcome(() =>
        createSnapshot({
          reads: [
            {
              name: 'm',
              snapshot: () => {
                throw new ContractDefinitionError('own', 'p', 'detail');
              },
            },
          ],
        }),
      ),
    ).toBe('ContractDefinitionError: own (p): detail');
  });

  it('the snapshot module returned null: a module rejection, not parsing null', () => {
    const dir = mkdtempSync(join(tmpdir(), 'contracts-edges-module-'));
    try {
      writeFileSync(join(dir, 'null.cjs'), 'module.exports = { snapshot: () => null };\n');
      expect(outcome(() => loadSnapshotModule('null.cjs', dir))).toBe(
        `SnapshotFormatError: ${join(dir, 'null.cjs')}: not a contracts snapshot: the module exports neither snapshot nor default (a snapshot or a function returning it)`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('versions', () => {
  it.each<readonly [unknown, unknown]>([
    ['10.20.30', { major: 10, minor: 20, patch: 30 }],
    ['1.2.3', { major: 1, minor: 2, patch: 3 }],
    ['1.2', { major: 1, minor: 2, patch: 0 }],
    ['0.0.0', { major: 0, minor: 0, patch: 0 }],
    ['01.2', null],
    ['1.2.03', null],
    ['1.2.3.4', null],
    [1.2, null],
  ])('%p', (version, expected) => {
    expect(parseVersion(version)).toEqual(expected);
  });

  it('comparison by patch: the sign of the difference', () => {
    const [a, b] = [parseVersion('1.2.3'), parseVersion('1.2.5')];
    if (a === null || b === null) {
      throw new Error('the fixture versions are not parsed');
    }
    expect(compareVersions(a, b)).toBeLessThan(0);
    expect(compareVersions(b, a)).toBeGreaterThan(0);
  });
});

describe('errors: exact text', () => {
  it.each<readonly [string, () => Error, string]>([
    [
      'no version',
      () => new ContractVersionError('c', 'missing', undefined, '1.0.0'),
      'ContractVersionError: c: the payload has no contract version (expected 1.0.0)',
    ],
    [
      'version not parsed',
      () => new ContractVersionError('c', 'malformed', 'x', '1.0.0'),
      'ContractVersionError: c: the contract version is not parsed: "x" (expected 1.0.0)',
    ],
    [
      'foreign major',
      () => new ContractVersionError('c', 'foreign-major', '2.0.0', '1.0.0'),
      'ContractVersionError: c: version 2.0.0 is a foreign major, the reader understands 1.0.0',
    ],
    ['comparison without a path', () => new ShapeComparisonError('c', '', 'd'), 'ShapeComparisonError: c: d'],
    [
      'comparison with a path',
      () => new ShapeComparisonError('c', 'a.b', 'd'),
      'ShapeComparisonError: c (a.b): d',
    ],
    [
      'payload: several issues',
      () =>
        new ContractPayloadError('c', [
          { path: '', message: 'm1' },
          { path: 'a', message: 'm2' },
        ]),
      'ContractPayloadError: c: the payload does not match the contract: (root): m1; a: m2',
    ],
  ])('%s', (_name, make, expected) => {
    const made = make();
    expect(`${made.name}: ${made.message}`).toBe(expected);
  });

  it('cmd.exe: a path with a line break is a snapshot rejection with the path; a quote and % are not', () => {
    expect(outcome(() => quoteCmdArgument('a\nb'))).toBe(
      'ContractDefinitionError: snapshot (a\nb): a path with a line break cannot be passed to cmd.exe; rename it',
    );
    expect(outcome(() => quoteCmdArgument('a"b%c%'))).toBe('^^^"a\\^^^"b^^^%c^^^%^^^"');
  });
});

describe('routes ↔ handlers', () => {
  it('every kind of divergence has its own code and text; a duplicate of a foreign handler too', () => {
    const verdict = checkRoutes({
      declared: ['a', 'b', 'c', 'd'],
      handled: ['b', 'c', 'd', 'd', 'x', 'f', 'f'],
      unhandled: { b: 'r', gone: 'r' },
      foreign: { f: 'r', g: 'r', c: 'r' },
    });
    const route = (contract: string, code: string, message: string) => ({
      contract,
      code,
      path: '',
      message: `route "${contract}": ${message}`,
    });
    const stale = 'recorded as foreign, but there is no handler or the route is our own: the entry is stale';
    expect(verdict).toEqual({
      ok: false,
      violations: [
        route('a', FINDING_CODE.routeUnhandled, 'declared in the contract, there is no handler'),
        route(
          'b',
          FINDING_CODE.routeUnhandled,
          'recorded as unhandled, but there is a handler: the entry is stale',
        ),
        route('c', FINDING_CODE.routeUndeclared, stale),
        route('d', FINDING_CODE.routeDuplicated, '2 handlers'),
        route('f', FINDING_CODE.routeDuplicated, '2 handlers'),
        route('g', FINDING_CODE.routeUndeclared, stale),
        route(
          'gone',
          FINDING_CODE.routeUnhandled,
          'recorded as unhandled, but the contract does not have it: the entry is stale',
        ),
        route('x', FINDING_CODE.routeUndeclared, 'there is a handler, the contract has no such route'),
      ],
      unproven: [],
      notes: [],
    });
  });
});

describe('CLI flags', () => {
  it.each<readonly [readonly string[], unknown]>([
    [['x'], 'Error: extra argument "x"'],
    [['--nope', 'v'], 'Error: unknown flag --nope'],
    [['--a'], 'Error: flag --a has no value'],
    [['--a', '--b', 'v'], 'Error: flag --a has no value'],
    [['--a', 'x--'], { a: 'x--' }],
    [['--a=v'], { a: 'v' }],
    [['--a='], 'Error: flag --a has no value'],
    [['--json'], { json: 'true' }],
    [['--json=1'], 'Error: flag --json takes no value, but "1" was passed'],
    [['--a', '1', '--a', '2'], 'Error: flag --a is given twice: which value was meant cannot be guessed'],
  ])('%j', (argv, expected) => {
    expect(outcome(() => parseFlags(argv, ['a', 'b'], ['json']))).toEqual(expected);
  });
});

describe('runtime: the contract and its helpers', () => {
  it('a non-string contract name is a rejection, not a TypeError', () => {
    expect(
      outcome(() => defineContract({ name: 1 as unknown as string, version: '1.0.0', schema: z.object({}) })),
    ).toBe('ContractDefinitionError: contract: the contract name is empty');
  });

  it('an example with several issues: all joined with "; "', () => {
    expect(
      outcome(() =>
        defineContract({
          name: 't',
          version: '1.0.0',
          schema: z.object({ a: z.string(), b: z.number() }),
          examples: [{}],
        }),
      ),
    ).toBe(
      'ContractDefinitionError: t (examples[0]): the example does not pass the schema: a: Invalid input: expected string, received undefined; b: Invalid input: expected number, received undefined',
    );
  });

  it('writing with a field outside the contract is a rejection with a path and a reason; newer by minor without an observer is read', () => {
    const task = defineContract({ name: 't', version: '1.0.0', schema: z.object({ a: z.string() }) });
    expect(outcome(() => task.write({ a: 'x', x: 1 } as { a: string }))).toBe(
      'ContractPayloadError: t: the payload does not match the contract: x: a field outside the contract: the writer may not put it',
    );
    expect(outcome(() => task.read({ a: 'x', contractVersion: '1.5.0' }))).toEqual({
      data: { a: 'x' },
      version: '1.5.0',
      unknownFields: [],
      omittedUnknownFields: 0,
    });
  });

  it('mergeUnknownFields: nesting ceiling: the last allowed and the first extra level', () => {
    const nest = (depth: number): Record<string, unknown> => {
      let value: Record<string, unknown> = {};
      for (let index = 0; index < depth; index += 1) {
        value = { a: value };
      }
      return value;
    };
    expect(outcome(() => mergeUnknownFields(nest(256), nest(256)))).toEqual(nest(256));
    expect(outcome(() => mergeUnknownFields(nest(257), nest(257)))).toBe(
      `ContractPayloadError: contract: the payload does not match the contract: (root): nesting deeper than ${CONTRACT_FORMAT.MAX_SHAPE_DEPTH} levels`,
    );
  });

  it('mergeUnknownFields: the nesting ceiling also counts arrays', () => {
    const nestArrays = (depth: number): unknown => {
      let value: unknown = {};
      for (let index = 0; index < depth; index += 1) {
        value = [value];
      }
      return value;
    };
    expect(outcome(() => mergeUnknownFields(nestArrays(256), nestArrays(256)))).toEqual(nestArrays(256));
    expect(outcome(() => mergeUnknownFields(nestArrays(257), nestArrays(257)))).toBe(
      `ContractPayloadError: contract: the payload does not match the contract: (root): nesting deeper than ${CONTRACT_FORMAT.MAX_SHAPE_DEPTH} levels`,
    );
  });

  it('an asynchronous schema is a contract rejection without a path', () => {
    const asyncTask = defineContract({
      name: 'async-task',
      version: '1.0.0',
      schema: z.object({ a: z.string() }).refine(async () => true),
    });
    expect(outcome(() => asyncTask.read({ a: 'x', contractVersion: '1.0.0' }))).toBe(
      'ContractDefinitionError: async-task: an asynchronous schema (async refine/transform): contract parsing is synchronous',
    );
  });

  it('mergeUnknownFields: output fields are kept, mismatching shapes give the output as is', () => {
    expect(mergeUnknownFields({ a: 1, d: 2 }, { a: 1, x: 3 })).toEqual({ a: 1, d: 2, x: 3 });
    expect(mergeUnknownFields([1], { a: 1 })).toEqual([1]);
    expect(mergeUnknownFields([{}, {}], [{ x: 1 }])).toEqual([{}, {}]);
    expect(mergeUnknownFields([{}], { length: 1, 0: { x: 1 } })).toEqual([{}]);
  });

  it('findUnknownFields: an undefined field, different lengths and array shapes are not findings', () => {
    const like = (value: unknown): object =>
      Object.assign(Object.create(Object.create(null) as object) as object, { length: 1, 0: value });
    expect(findUnknownFields({ a: 1 }, [1])).toEqual([]);
    expect(findUnknownFields({ a: undefined }, {})).toEqual([]);
    expect(findUnknownFields([{ a: 1 }, { b: 1 }], [{}])).toEqual([]);
    expect(findUnknownFields([{ a: 1 }], { 0: {} })).toEqual([]);
    expect(findUnknownFields([{ a: 1 }], { length: 1, 0: {} })).toEqual([]);
    expect(findUnknownFields(like({ a: 1 }), like({}))).toEqual([]);
    // Twin: equal lengths give a finding.
    expect(findUnknownFields([{ a: 1 }], [{}])).toEqual(['[0].a']);
  });

  it('isPlainObject and issuePath at the edges', () => {
    class Box {
      readonly v = 1;
    }
    expect([undefined, 'x', new Box(), [], Object.create(null), {}].map(isPlainObject)).toEqual([
      false,
      false,
      false,
      false,
      true,
      true,
    ]);
    expect(issuePath(undefined)).toBe('');
    expect(issuePath([null as unknown as PropertyKey, { key: 'a' }, 0])).toBe('null.a.0');
  });

  it('notifyObserver without a hook: neither a call nor a warning', () => {
    const warn = jest.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    try {
      notifyObserver<{ readonly x: number }>(undefined, { x: 1 });
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('deepFreeze: null inside and a cycle without an exception; constant dictionaries are frozen', () => {
    const cyclic: Record<string, unknown> = { n: null };
    cyclic.self = cyclic;
    expect(() => deepFreeze(cyclic)).not.toThrow();
    expect(Object.isFrozen(cyclic)).toBe(true);
    expect([Object.isFrozen(CONTRACT_FORMAT), Object.isFrozen(FINDING_CODE)]).toEqual([true, true]);
  });
});
