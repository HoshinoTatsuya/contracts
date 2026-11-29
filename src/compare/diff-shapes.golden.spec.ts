import type { Shape } from '../types/shape.type';
import { diffShapes } from './diff-shapes';

/**
 * A "golden" table: the exact outcome (code, path, TEXT) for every case. The expectations were written
 * by a generator from the built package and read by eye; a change of behaviour or of a finding text
 * must change this table deliberately.
 */

const CASES: ReadonlyArray<readonly [string, Shape, Shape, readonly string[]]> = [
  [
    'identical',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    [],
  ],
  ['kind', { kind: 'string' }, { kind: 'number' }, ['mirror-difference  — root: A string, B number']],
  [
    'fields and optionality',
    {
      kind: 'object',
      fields: {
        a: { optional: false, shape: { kind: 'string' } },
        b: { optional: true, shape: { kind: 'number' } },
      },
      unknownKeys: 'strip',
    },
    {
      kind: 'object',
      fields: {
        a: { optional: true, shape: { kind: 'string' } },
        c: { optional: false, shape: { kind: 'boolean' } },
      },
      unknownKeys: 'strip',
    },
    [
      'mirror-difference b — "b": the field exists A, not B',
      'mirror-difference c — "c": the field exists B, not A',
      'mirror-difference a — "a": A required, B optional',
    ],
  ],
  [
    'extra field policy',
    { kind: 'object', fields: {}, unknownKeys: 'strip' },
    { kind: 'object', fields: {}, unknownKeys: 'reject' },
    ['mirror-difference  — root: unknown fields: A drops, B rejects'],
  ],
  [
    'keep policy and rest',
    { kind: 'object', fields: {}, unknownKeys: 'keep', rest: { kind: 'number' } },
    { kind: 'object', fields: {}, unknownKeys: 'keep', rest: { kind: 'string' } },
    ['mirror-difference {*} — "{*}": A number, B string'],
  ],
  [
    'enum',
    { kind: 'enum', values: ['a', 'b'] },
    { kind: 'enum', values: ['b', 'c'] },
    [
      'mirror-difference  — root: wire strings only A: "a"',
      'mirror-difference  — root: wire strings only B: "c"',
    ],
  ],
  [
    'array',
    { kind: 'array', element: { kind: 'number' }, minItems: 1 },
    { kind: 'array', element: { kind: 'string' }, maxItems: 3 },
    [
      'mirror-difference  — root: length bounds A [1, ∞], B [0, 3]',
      'mirror-difference [] — "[]": A number, B string',
    ],
  ],
  [
    'record',
    { kind: 'record', key: { kind: 'string' }, value: { kind: 'number' } },
    { kind: 'record', key: { kind: 'string', minLength: 1 }, value: { kind: 'string' } },
    [
      'mirror-difference {key} — "{key}": constraints A {}, B {"minLength":1}',
      'mirror-difference {*} — "{*}": A number, B string',
    ],
  ],
  [
    'tuple: length and rest',
    { kind: 'tuple', items: [{ kind: 'number' }, { kind: 'string' }], rest: { kind: 'boolean' } },
    { kind: 'tuple', items: [{ kind: 'number' }] },
    [
      'mirror-difference  — root: tuple A of 2, B of 1',
      'mirror-difference  — root: tuple rest exists A, not B',
    ],
  ],
  [
    'tuple: the rest on the other side',
    { kind: 'tuple', items: [{ kind: 'number' }] },
    { kind: 'tuple', items: [{ kind: 'number' }], rest: { kind: 'boolean' } },
    ['mirror-difference  — root: tuple rest exists B, not A'],
  ],
  [
    'tuple: the rests differ',
    { kind: 'tuple', items: [{ kind: 'number' }], rest: { kind: 'boolean' } },
    { kind: 'tuple', items: [{ kind: 'number' }], rest: { kind: 'string' } },
    ['mirror-difference [...] — "[...]": A boolean, B string'],
  ],
  [
    'union: one variant of the same kind',
    { kind: 'union', options: [{ kind: 'string' }, { kind: 'number', minimum: 1 }] },
    { kind: 'union', options: [{ kind: 'string' }, { kind: 'number' }] },
    ['mirror-difference  — root: constraints A {"minimum":1}, B {}'],
  ],
  [
    'union: variants of different kinds',
    { kind: 'union', options: [{ kind: 'string' }, { kind: 'number' }] },
    { kind: 'union', options: [{ kind: 'string' }, { kind: 'boolean' }] },
    [
      'mirror-difference  — root: variant number exists A, not B',
      'mirror-difference  — root: variant boolean exists B, not A',
    ],
  ],
  [
    'union: two variants',
    { kind: 'union', options: [{ kind: 'string' }, { kind: 'number' }, { kind: 'boolean' }] },
    { kind: 'union', options: [{ kind: 'string' }, { kind: 'null' }, { kind: 'literal', value: 1 }] },
    [
      'mirror-difference  — root: variant boolean exists A, not B',
      'mirror-difference  — root: variant number exists A, not B',
      'mirror-difference  — root: variant literal 1 exists B, not A',
      'mirror-difference  — root: variant null exists B, not A',
    ],
  ],
  [
    'number constraints',
    { kind: 'number', minimum: 1 },
    { kind: 'number', minimum: 2 },
    ['mirror-difference  — root: constraints A {"minimum":1}, B {"minimum":2}'],
  ],
  [
    'opaque: the bound and lower (the reason text is not compared)',
    {
      kind: 'opaque',
      reason: 'transform',
      upper: { kind: 'string' },
      lower: { kind: 'enum', values: ['a'] },
    },
    { kind: 'opaque', reason: 'refine', upper: { kind: 'number' } },
    [
      'mirror-difference  — root: A string, B number',
      'mirror-difference  — root: surely accepted A string "a", B nothing',
      'not-proven  — root: string (transform): a match of the copies does not prove that the semantics outside the shape is the same',
      'not-proven  — root: number (refine): a match of the copies does not prove that the semantics outside the shape is the same',
    ],
  ],
  [
    'opaque: the behaviour is described (semantics), so it is compared',
    { kind: 'opaque', reason: 'default', exact: true, semantics: 'default "low"', upper: { kind: 'string' } },
    {
      kind: 'opaque',
      reason: 'default',
      exact: true,
      semantics: 'default "high"',
      upper: { kind: 'string' },
    },
    ['mirror-difference  — root: behaviour A "default "low"", B "default "high""'],
  ],
  [
    'opaque against the same',
    { kind: 'opaque', reason: 'transform', upper: { kind: 'string' } },
    { kind: 'opaque', reason: 'transform', upper: { kind: 'string' } },
    [
      'not-proven  — root: string (transform): a match of the copies does not prove that the semantics outside the shape is the same',
    ],
  ],
  [
    'opaque inside an object, an array, a record, a tuple and rest',
    {
      kind: 'object',
      fields: {
        a: {
          optional: false,
          shape: { kind: 'array', element: { kind: 'opaque', reason: 'refine', upper: { kind: 'string' } } },
        },
        r: {
          optional: false,
          shape: {
            kind: 'record',
            key: { kind: 'string' },
            value: { kind: 'opaque', reason: 'refine', upper: { kind: 'number' } },
          },
        },
        t: {
          optional: false,
          shape: {
            kind: 'tuple',
            items: [{ kind: 'opaque', reason: 'x', upper: { kind: 'string' } }],
            rest: { kind: 'opaque', reason: 'y', upper: { kind: 'string' } },
          },
        },
      },
      unknownKeys: 'keep',
      rest: { kind: 'opaque', reason: 'z', upper: { kind: 'string' } },
    },
    {
      kind: 'object',
      fields: {
        a: {
          optional: false,
          shape: { kind: 'array', element: { kind: 'opaque', reason: 'refine', upper: { kind: 'string' } } },
        },
        r: {
          optional: false,
          shape: {
            kind: 'record',
            key: { kind: 'string' },
            value: { kind: 'opaque', reason: 'refine', upper: { kind: 'number' } },
          },
        },
        t: {
          optional: false,
          shape: {
            kind: 'tuple',
            items: [{ kind: 'opaque', reason: 'x', upper: { kind: 'string' } }],
            rest: { kind: 'opaque', reason: 'y', upper: { kind: 'string' } },
          },
        },
      },
      unknownKeys: 'keep',
      rest: { kind: 'opaque', reason: 'z', upper: { kind: 'string' } },
    },
    [
      'not-proven a[] — "a[]": string (refine): a match of the copies does not prove that the semantics outside the shape is the same',
      'not-proven r{*} — "r{*}": number (refine): a match of the copies does not prove that the semantics outside the shape is the same',
      'not-proven t[0] — "t[0]": string (x): a match of the copies does not prove that the semantics outside the shape is the same',
      'not-proven t[...] — "t[...]": string (y): a match of the copies does not prove that the semantics outside the shape is the same',
      'not-proven {*} — "{*}": string (z): a match of the copies does not prove that the semantics outside the shape is the same',
    ],
  ],
  [
    'Date, bigint, undefined in an array and a tuple',
    {
      kind: 'object',
      fields: {
        d: { optional: false, shape: { kind: 'date' } },
        b: { optional: false, shape: { kind: 'bigint' } },
        a: {
          optional: false,
          shape: {
            kind: 'array',
            element: { kind: 'union', options: [{ kind: 'string' }, { kind: 'undefined' }] },
          },
        },
        t: {
          optional: false,
          shape: {
            kind: 'tuple',
            items: [{ kind: 'union', options: [{ kind: 'string' }, { kind: 'undefined' }] }],
            rest: { kind: 'union', options: [{ kind: 'number' }, { kind: 'undefined' }] },
          },
        },
      },
      unknownKeys: 'strip',
    },
    {
      kind: 'object',
      fields: {
        d: { optional: false, shape: { kind: 'date' } },
        b: { optional: false, shape: { kind: 'bigint' } },
        a: {
          optional: false,
          shape: {
            kind: 'array',
            element: { kind: 'union', options: [{ kind: 'string' }, { kind: 'undefined' }] },
          },
        },
        t: {
          optional: false,
          shape: {
            kind: 'tuple',
            items: [{ kind: 'union', options: [{ kind: 'string' }, { kind: 'undefined' }] }],
            rest: { kind: 'union', options: [{ kind: 'number' }, { kind: 'undefined' }] },
          },
        },
      },
      unknownKeys: 'strip',
    },
    [
      'json-lossy a[] — "a[]": undefined in an array travels over JSON as null',
      'json-lossy b — "b": bigint does not survive JSON',
      'json-lossy d — "d": date does not survive JSON',
      'json-lossy t[0] — "t[0]": undefined in an array travels over JSON as null',
      'json-lossy t[...] — "t[...]": undefined in an array travels over JSON as null',
    ],
  ],
  [
    'undefined outside an array is not a loss',
    { kind: 'union', options: [{ kind: 'string' }, { kind: 'undefined' }] },
    { kind: 'union', options: [{ kind: 'string' }, { kind: 'undefined' }] },
    [],
  ],
];

describe('diffShapes: exact findings', () => {
  it.each(CASES)('%s', (_name, a, b, expected) => {
    expect(
      diffShapes(a, b, { contract: 'c', labels: ['A', 'B'] }).map(
        (finding) => `${finding.code} ${finding.path} — ${finding.message}`,
      ),
    ).toEqual(expected);
  });

  it('the default side labels are "here" and "there"', () => {
    expect(diffShapes({ kind: 'string' }, { kind: 'number' }, { contract: 'c' })[0]?.message).toBe(
      'root: here string, there number',
    );
  });
});
