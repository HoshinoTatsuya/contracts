import type { PayloadIssue } from '../types/payload-issue.type';
import type { Shape } from '../types/shape.type';
import { validateAgainstShape } from './validate-against-shape';

/**
 * A "golden" table: the exact outcome (code, path, TEXT) for every case. The expectations were written
 * by a generator from the built package and read by eye; a change of behaviour or of a finding text
 * must change this table deliberately.
 */

const CASES: ReadonlyArray<
  readonly [string, Shape, readonly unknown[], ReadonlyArray<readonly PayloadIssue[]>]
> = [
  [
    'string: length and pattern',
    { kind: 'string', minLength: 2, maxLength: 3, patterns: ['/^a/i'] },
    ['A', 'abcd', 'b', 'Ab', 7],
    [
      [{ path: '', message: 'shorter than 2' }],
      [{ path: '', message: 'longer than 3' }],
      [{ path: '', message: 'shorter than 2; does not pass /^a/i' }],
      [],
      [{ path: '', message: 'expected string, got 7' }],
    ],
  ],
  [
    'number: all constraints',
    {
      kind: 'number',
      integer: true,
      minimum: 0,
      exclusiveMinimum: 1,
      maximum: 10,
      exclusiveMaximum: 9,
      multipleOf: 2,
    },
    [-1, 1, 1.5, 9, 11, 3, 4, 'x', Number.NaN, Number.POSITIVE_INFINITY],
    [
      [{ path: '', message: 'must be greater than 1; not a multiple of 2' }],
      [{ path: '', message: 'must be greater than 1; not a multiple of 2' }],
      [{ path: '', message: 'not an integer; not a multiple of 2' }],
      [{ path: '', message: 'must be less than 9; not a multiple of 2' }],
      [{ path: '', message: 'must be less than 9; not a multiple of 2' }],
      [{ path: '', message: 'not a multiple of 2' }],
      [],
      [{ path: '', message: 'expected integer, got "x"' }],
      [{ path: '', message: 'expected integer, got NaN' }],
      [{ path: '', message: 'expected integer, got Infinity' }],
    ],
  ],
  [
    'simple kinds',
    { kind: 'boolean' },
    [true, 'true'],
    [[], [{ path: '', message: 'expected boolean, got "true"' }]],
  ],
  ['null', { kind: 'null' }, [null, 0], [[], [{ path: '', message: 'expected null, got 0' }]]],
  [
    'undefined',
    { kind: 'undefined' },
    [undefined, null],
    [[], [{ path: '', message: 'expected undefined, got null' }]],
  ],
  [
    'enum',
    { kind: 'enum', values: ['a'] },
    ['a', 'b', 1],
    [
      [],
      [{ path: '', message: 'expected string "a", got "b"' }],
      [{ path: '', message: 'expected string "a", got 1' }],
    ],
  ],
  [
    'literal',
    { kind: 'literal', value: 1 },
    [1, 2],
    [[], [{ path: '', message: 'expected literal 1, got 2' }]],
  ],
  [
    'pattern',
    { kind: 'template', pattern: '^lock:' },
    ['lock:1', 'x', 1],
    [
      [],
      [{ path: '', message: 'expected string matching /^lock:/, got "x"' }],
      [{ path: '', message: 'expected string matching /^lock:/, got 1' }],
    ],
  ],
  [
    'a pattern that does not compile',
    { kind: 'template', pattern: '(' },
    ['('],
    [[{ path: '', message: 'expected string matching /(/, got "("' }]],
  ],
  ['unknown', { kind: 'unknown' }, [1, null], [[], []]],
  ['never', { kind: 'never' }, [1], [[{ path: '', message: 'a value is not allowed here' }]]],
  [
    'opaque: outside and inside upper',
    { kind: 'opaque', reason: 'transform', upper: { kind: 'string' } },
    ['x', 1],
    [[], [{ path: '', message: 'expected string, got 1' }]],
  ],
  [
    'Date: only an instance',
    { kind: 'date' },
    ['2020-01-01T00:00:00.000Z'],
    [[{ path: '', message: 'expected date, got "2020-01-01T00:00:00.000Z"' }]],
  ],
  ['bigint', { kind: 'bigint' }, [1], [[{ path: '', message: 'expected bigint, got 1' }]]],
  [
    'object: required, optional, nested',
    {
      kind: 'object',
      fields: {
        a: { optional: false, shape: { kind: 'string' } },
        b: { optional: true, shape: { kind: 'number' } },
        c: {
          optional: true,
          shape: {
            kind: 'object',
            fields: { d: { optional: false, shape: { kind: 'boolean' } } },
            unknownKeys: 'strip',
          },
        },
      },
      unknownKeys: 'strip',
    },
    [{}, { a: 'x', b: 'y' }, { a: 'x', c: { d: 1 } }, [], null, 'x', { a: 'x', b: undefined }],
    [
      [{ path: 'a', message: 'a required field is missing' }],
      [{ path: 'b', message: 'expected number, got "y"' }],
      [{ path: 'c.d', message: 'expected boolean, got 1' }],
      [{ path: '', message: 'expected object {a, b, c}, got []' }],
      [{ path: '', message: 'expected object {a, b, c}, got null' }],
      [{ path: '', message: 'expected object {a, b, c}, got "x"' }],
      [],
    ],
  ],
  [
    'object: strict',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'reject' },
    [{ a: 'x', z: 1, u: undefined }],
    [[{ path: 'z', message: 'a field that the strict object does not know' }]],
  ],
  [
    'object: keep with rest',
    {
      kind: 'object',
      fields: { a: { optional: false, shape: { kind: 'string' } } },
      unknownKeys: 'keep',
      rest: { kind: 'number' },
    },
    [{ a: 'x', z: 'y', w: 1 }],
    [[{ path: 'z', message: 'expected number, got "y"' }]],
  ],
  ['object: keep without rest', { kind: 'object', fields: {}, unknownKeys: 'keep' }, [{ z: 'y' }], [[]]],
  [
    'record',
    { kind: 'record', key: { kind: 'string', minLength: 2 }, value: { kind: 'number' } },
    [{ ab: 1, c: 'x' }, [], null],
    [
      [
        { path: 'c{key}', message: 'shorter than 2' },
        { path: 'c', message: 'expected number, got "x"' },
      ],
      [{ path: '', message: 'expected record number, got []' }],
      [{ path: '', message: 'expected record number, got null' }],
    ],
  ],
  [
    'array',
    { kind: 'array', element: { kind: 'number' }, minItems: 1, maxItems: 2 },
    [[], [1, 'x', 3], 'x'],
    [
      [{ path: '', message: '0 elements, allowed [1, 2]' }],
      [
        { path: '', message: '3 elements, allowed [1, 2]' },
        { path: '[1]', message: 'expected number, got "x"' },
      ],
      [{ path: '', message: 'expected array number, got "x"' }],
    ],
  ],
  [
    'tuple',
    {
      kind: 'tuple',
      items: [{ kind: 'number' }, { kind: 'union', options: [{ kind: 'string' }, { kind: 'undefined' }] }],
    },
    [[1], [1, 'a', 3], [1, 2], 'x'],
    [
      [],
      [{ path: '', message: '3 elements, a tuple of 2' }],
      [{ path: '[1]', message: 'expected string | undefined, got 2' }],
      [{ path: '', message: 'expected tuple of 2, got "x"' }],
    ],
  ],
  [
    'tuple with a rest',
    { kind: 'tuple', items: [{ kind: 'number' }], rest: { kind: 'string' } },
    [[1, 'a', 'b', 3]],
    [[{ path: '[3]', message: 'expected string, got 3' }]],
  ],
  [
    'object union: the closest variant',
    {
      kind: 'union',
      options: [
        {
          kind: 'object',
          fields: {
            a: { optional: false, shape: { kind: 'string' } },
            b: { optional: false, shape: { kind: 'string' } },
          },
          unknownKeys: 'strip',
        },
        {
          kind: 'object',
          fields: { c: { optional: false, shape: { kind: 'string' } } },
          unknownKeys: 'strip',
        },
      ],
    },
    [{ a: 'x' }, 1],
    [
      [{ path: 'b', message: 'a required field is missing' }],
      [{ path: '', message: 'expected object {a, b} | object {c}, got 1' }],
    ],
  ],
  [
    'primitive union',
    { kind: 'union', options: [{ kind: 'string' }, { kind: 'number' }] },
    [true],
    [[{ path: '', message: 'expected number | string, got true' }]],
  ],
];

describe('validateAgainstShape: exact issues', () => {
  it.each(CASES)('%s', (_name, shape, values, expected) => {
    expect(values.map((value) => validateAgainstShape(value, shape))).toEqual(expected);
  });

  it('a Date instance is accepted', () => {
    expect(validateAgainstShape(new Date(0), { kind: 'date' })).toEqual([]);
  });

  it('bigint is accepted', () => {
    expect(validateAgainstShape(BigInt(1), { kind: 'bigint' })).toEqual([]);
  });
});
