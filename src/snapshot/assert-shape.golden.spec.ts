import { assertShape } from './assert-shape';

/**
 * A "golden" table of parsing a shape from a foreign snapshot: allowed nodes that
 * the check must not reject (literals, integer, record keys of all kinds,
 * a tuple without rest), and forbidden ones, with the exact text naming the node and the key.
 * The expectations were written from the built package and read by eye.
 */
const S = { kind: 'string' };
const CASES: ReadonlyArray<readonly [string, unknown, string]> = [
  [
    'null as a field shape',
    { kind: 'object', unknownKeys: 'strip', fields: { a: { optional: false, shape: null } } },
    'SnapshotFormatError: peer: not a contracts snapshot: a: the shape is not an object',
  ],
  [
    'kind is a prototype property name',
    { kind: 'toString' },
    'SnapshotFormatError: peer: not a contracts snapshot: (root): unknown shape kind "toString"',
  ],
  [
    'kind is an array with a string',
    { kind: ['string'] },
    'SnapshotFormatError: peer: not a contracts snapshot: (root): unknown shape kind ["string"]',
  ],
  [
    'several unfamiliar node keys',
    { kind: 'boolean', x: 1, y: 2 },
    'SnapshotFormatError: peer: not a contracts snapshot: (root): unfamiliar keys of node "boolean": x, y',
  ],
  [
    'exclusiveMinimum is not a number',
    { kind: 'number', exclusiveMinimum: 'x' },
    'SnapshotFormatError: peer: not a contracts snapshot: (root): exclusiveMinimum is not a number',
  ],
  [
    'maximum is not a number',
    { kind: 'number', maximum: 'x' },
    'SnapshotFormatError: peer: not a contracts snapshot: (root): maximum is not a number',
  ],
  [
    'exclusiveMaximum is not a number',
    { kind: 'number', exclusiveMaximum: 'x' },
    'SnapshotFormatError: peer: not a contracts snapshot: (root): exclusiveMaximum is not a number',
  ],
  ['integer true is allowed', { kind: 'number', integer: true, minimum: 0, exclusiveMaximum: 10 }, 'ok'],
  [
    'integer is not true',
    { kind: 'number', integer: false },
    'SnapshotFormatError: peer: not a contracts snapshot: (root): integer is not true',
  ],
  [
    'maxItems is not a number',
    { kind: 'array', element: S, maxItems: 'x' },
    'SnapshotFormatError: peer: not a contracts snapshot: (root): maxItems is not a number',
  ],
  [
    'patterns with a non-string value',
    { kind: 'string', patterns: ['/a/', 1] },
    'SnapshotFormatError: peer: not a contracts snapshot: (root): patterns is not a list of strings',
  ],
  [
    'enum with a non-string value',
    { kind: 'enum', values: ['a', 1] },
    'SnapshotFormatError: peer: not a contracts snapshot: (root): enum without a list of strings',
  ],
  ['number literal', { kind: 'literal', value: 1 }, 'ok'],
  ['boolean literal', { kind: 'literal', value: true }, 'ok'],
  [
    'string literal',
    { kind: 'literal', value: 'x' },
    'SnapshotFormatError: peer: not a contracts snapshot: (root): a literal that is neither a number nor a boolean',
  ],
  [
    'fields: null',
    { kind: 'object', fields: null, unknownKeys: 'strip' },
    'SnapshotFormatError: peer: not a contracts snapshot: (root): an object without fields',
  ],
  [
    'a field with several unfamiliar keys',
    { kind: 'object', unknownKeys: 'strip', fields: { a: { optional: true, shape: S, x: 1, y: 2 } } },
    'SnapshotFormatError: peer: not a contracts snapshot: (root): field a: unfamiliar keys x, y',
  ],
  ['record key enum', { kind: 'record', key: { kind: 'enum', values: ['a'] }, value: S }, 'ok'],
  ['record key template', { kind: 'record', key: { kind: 'template', pattern: '^a' }, value: S }, 'ok'],
  ['record key number', { kind: 'record', key: { kind: 'number' }, value: S }, 'ok'],
  ['record key union', { kind: 'record', key: { kind: 'union', options: [S] }, value: S }, 'ok'],
  ['record key opaque', { kind: 'record', key: { kind: 'opaque', reason: 'r', upper: S }, value: S }, 'ok'],
  [
    'record key boolean',
    { kind: 'record', key: { kind: 'boolean' }, value: S },
    'SnapshotFormatError: peer: not a contracts snapshot: (root): record key of kind "boolean": a JSON key is a string',
  ],
  ['tuple without rest', { kind: 'tuple', items: [S] }, 'ok'],
  [
    'tuple with a rest that is not a shape',
    { kind: 'tuple', items: [S], rest: 1 },
    'SnapshotFormatError: peer: not a contracts snapshot: [...]: the shape is not an object',
  ],
];

describe('assertShape: exact outcomes', () => {
  it.each(CASES)('%s', (_name, shape, expected) => {
    let result: string;
    try {
      assertShape(shape, 'peer', '');
      result = 'ok';
    } catch (error) {
      result = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    }
    expect(result).toBe(expected);
  });
});
