import { parseSnapshot } from './parse-snapshot';

/**
 * A "golden" table: the exact outcome (code, path, TEXT) for every case. The expectations were written
 * by a generator from the built package and read by eye; a change of behaviour or of a finding text
 * must change this table deliberately.
 */

const ENTRY = {
  role: 'reader',
  version: '1.0.0',
  versionField: 'contractVersion',
  legacyVersion: null,
  extraFields: 'refused',
  shape: { kind: 'string' },
  wire: {},
  examples: [],
};
const SHAPES: ReadonlyArray<readonly [string, unknown, string]> = [
  [
    'not an object',
    'x',
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): the shape is not an object',
  ],
  [
    'array',
    [],
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): the shape is not an object',
  ],
  [
    'unknown kind',
    { kind: 'set' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): unknown shape kind "set"',
  ],
  [
    'kind is not a string',
    { kind: 1 },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): unknown shape kind 1',
  ],
  [
    'extra key',
    { kind: 'number', integer: true, flags: 'x' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): unfamiliar keys of node "number": flags',
  ],
  [
    'minLength is not a number',
    { kind: 'string', minLength: '1' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): minLength is not a number',
  ],
  [
    'maxLength NaN',
    { kind: 'string', maxLength: null },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): maxLength is not a number',
  ],
  [
    'patterns is not a list',
    { kind: 'string', patterns: '/a/' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): patterns is not a list of strings',
  ],
  [
    'patterns: not strings',
    { kind: 'string', patterns: [1] },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): patterns is not a list of strings',
  ],
  [
    'pattern that is not a literal',
    { kind: 'string', patterns: ['^a'] },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): pattern "^a" is not a /…/flags literal or does not compile',
  ],
  [
    'formats: not strings',
    { kind: 'string', formats: [1] },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): formats is not a list of strings',
  ],
  [
    'number: bounds are not numbers',
    { kind: 'number', minimum: 'a' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): minimum is not a number',
  ],
  [
    'number: integer is not true',
    { kind: 'number', integer: false },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): integer is not true',
  ],
  [
    'number: multipleOf',
    { kind: 'number', multipleOf: '2' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): multipleOf is not a number',
  ],
  [
    'enum without values',
    { kind: 'enum' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): enum without a list of strings',
  ],
  [
    'enum with a number',
    { kind: 'enum', values: [1] },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): enum without a list of strings',
  ],
  [
    'string literal',
    { kind: 'literal', value: 'a' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): a literal that is neither a number nor a boolean',
  ],
  [
    'template without pattern',
    { kind: 'template' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): pattern without pattern',
  ],
  [
    'template does not compile',
    { kind: 'template', pattern: '(' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): pattern "(" does not compile',
  ],
  [
    'object without fields',
    { kind: 'object', unknownKeys: 'strip' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): an object without fields',
  ],
  [
    'object: fields is an array',
    { kind: 'object', fields: [], unknownKeys: 'strip' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): an object without fields',
  ],
  [
    'object: policy',
    { kind: 'object', fields: {}, unknownKeys: 'drop' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): unknown extra field policy "drop"',
  ],
  [
    'object: a field without optional',
    { kind: 'object', fields: { a: { shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): field a without optional',
  ],
  [
    'object: a null field',
    { kind: 'object', fields: { a: null }, unknownKeys: 'strip' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): field a without optional',
  ],
  [
    'object: an extra field key',
    {
      kind: 'object',
      fields: { a: { optional: true, shape: { kind: 'string' }, deprecated: true } },
      unknownKeys: 'strip',
    },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): field a: unfamiliar keys deprecated',
  ],
  [
    'object: nested shape',
    { kind: 'object', fields: { a: { optional: true, shape: { kind: 'x' } } }, unknownKeys: 'strip' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: a: unknown shape kind "x"',
  ],
  [
    'object: nested path',
    {
      kind: 'object',
      fields: {
        a: {
          optional: true,
          shape: {
            kind: 'object',
            fields: { b: { optional: true, shape: { kind: 'x' } } },
            unknownKeys: 'strip',
          },
        },
      },
      unknownKeys: 'strip',
    },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: a.b: unknown shape kind "x"',
  ],
  [
    'object: rest',
    { kind: 'object', fields: {}, unknownKeys: 'keep', rest: { kind: 'x' } },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: {*}: unknown shape kind "x"',
  ],
  [
    'record: key',
    { kind: 'record', key: { kind: 'x' }, value: { kind: 'string' } },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: {key}: unknown shape kind "x"',
  ],
  [
    'record: value',
    { kind: 'record', key: { kind: 'string' }, value: { kind: 'x' } },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: {*}: unknown shape kind "x"',
  ],
  [
    'array: element',
    { kind: 'array', element: { kind: 'x' } },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: []: unknown shape kind "x"',
  ],
  [
    'array: minItems',
    { kind: 'array', element: { kind: 'string' }, minItems: 'x' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): minItems is not a number',
  ],
  [
    'tuple without items',
    { kind: 'tuple' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): a tuple without items',
  ],
  [
    'tuple: member',
    { kind: 'tuple', items: [{ kind: 'string' }, { kind: 'x' }] },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: [1]: unknown shape kind "x"',
  ],
  [
    'tuple: rest',
    { kind: 'tuple', items: [], rest: { kind: 'x' } },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: [...]: unknown shape kind "x"',
  ],
  [
    'union without options',
    { kind: 'union' },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): a union without options',
  ],
  [
    'union: variant',
    { kind: 'union', options: [{ kind: 'x' }] },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: |0: unknown shape kind "x"',
  ],
  [
    'opaque without reason',
    { kind: 'opaque', upper: { kind: 'string' } },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): an opaque node without reason',
  ],
  [
    'opaque: empty reason',
    { kind: 'opaque', reason: '', upper: { kind: 'string' } },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): an opaque node without reason',
  ],
  [
    'opaque: upper',
    { kind: 'opaque', reason: 'r', upper: { kind: 'x' } },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): unknown shape kind "x"',
  ],
  [
    'opaque: lower',
    { kind: 'opaque', reason: 'r', upper: { kind: 'string' }, lower: { kind: 'x' } },
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): unknown shape kind "x"',
  ],
];
const DOCUMENTS: ReadonlyArray<readonly [string, string, string]> = [
  [
    'not JSON',
    '{',
    "SnapshotFormatError: peer: not a contracts snapshot: not JSON (Expected property name or '}' in JSON at position 1 (line 1 column 2))",
  ],
  [
    'foreign format',
    '{"format":"x","contracts":{}}',
    'SnapshotFormatError: peer: not a contracts snapshot: format field "x", expected "contracts-snapshot/2"',
  ],
  [
    'format /1',
    '{"format":"contracts-snapshot/1","contracts":{}}',
    "SnapshotFormatError: peer: not a contracts snapshot: a snapshot of format /1 (library before 0.2.0): it did not tell z.unknown() from lost semantics (coerce, transform) and did not carry the writer policy; rebuild this side's snapshot with library 0.2.0 or newer",
  ],
  [
    'null',
    'null',
    'SnapshotFormatError: peer: not a contracts snapshot: the document is not an object but null',
  ],
  [
    'no contracts',
    '{"format":"contracts-snapshot/2"}',
    'SnapshotFormatError: peer: not a contracts snapshot: no contracts dictionary',
  ],
  [
    'contracts is an array',
    '{"format":"contracts-snapshot/2","contracts":[]}',
    'SnapshotFormatError: peer: not a contracts snapshot: no contracts dictionary',
  ],
  [
    'the entry is not an object',
    '{"format":"contracts-snapshot/2","contracts":{"m":1}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: the entry is not an object',
  ],
  [
    'null entry',
    '{"format":"contracts-snapshot/2","contracts":{"m":null}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: the entry is not an object',
  ],
  [
    'extra entry key',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{},"examples":[],"owner":"x"}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: unfamiliar entry keys: owner',
  ],
  [
    'role',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"proxy","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: unknown role "proxy"',
  ],
  [
    'version',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"x","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: version is not parsed: "x"',
  ],
  [
    'versionField',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":1,"legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: versionField is neither a string nor null',
  ],
  [
    'legacyVersion',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":"x","extraFields":"refused","shape":{"kind":"string"},"wire":{},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: legacyVersion is neither a version nor null: "x"',
  ],
  [
    'extraFields',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"maybe","shape":{"kind":"string"},"wire":{},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: unknown writer policy extraFields "maybe"',
  ],
  [
    'shape',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"x"},"wire":{},"examples":[]}}}',
    'SnapshotFormatError: peer: contract m: not a contracts snapshot: (root): unknown shape kind "x"',
  ],
  [
    'wire is not a dictionary',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":[],"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire is not a dictionary',
  ],
  [
    'wire null',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":null,"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire is not a dictionary',
  ],
  [
    'wire type',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":{"type":"regexp"}},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: unknown type "regexp"',
  ],
  [
    'wire value null',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":null},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: not an object',
  ],
  [
    'examples',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{},"examples":{}}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: examples is not an array',
  ],
  [
    'control: a valid one',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{},"examples":[]}}}',
    'ok',
  ],
  [
    'wire: not an object',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":"x"},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: not an object',
  ],
  [
    'wire: array',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":[]},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: not an object',
  ],
  [
    'wire: type is not a string',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":{"type":1}},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: unknown type 1',
  ],
  [
    'wire: string without value',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":{"type":"string"}},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: a value of the wrong kind for type string',
  ],
  [
    'wire: string with a number',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":{"type":"string","value":1}},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: a value of the wrong kind for type string',
  ],
  [
    'wire: number as a string',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":{"type":"number","value":"1"}},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: a value of the wrong kind for type number',
  ],
  [
    'wire: number null',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":{"type":"number","value":null}},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: a value of the wrong kind for type number',
  ],
  [
    'wire: boolean as a string',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":{"type":"boolean","value":"true"}},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: a value of the wrong kind for type boolean',
  ],
  [
    'wire: null with value',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":{"type":"null","value":1}},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: unfamiliar fields value',
  ],
  [
    'wire: template without value',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":{"type":"template","arity":1}},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: a value of the wrong kind for type template',
  ],
  [
    'wire: template arity as a string',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":{"type":"template","arity":"1","value":"k"}},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: a value of the wrong kind for type template',
  ],
  [
    'wire: template arity is fractional',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":{"type":"template","arity":1.5,"value":"k"}},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: a value of the wrong kind for type template',
  ],
  [
    'wire: template arity is negative',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"q":{"type":"template","arity":-1,"value":"k"}},"examples":[]}}}',
    'SnapshotFormatError: peer: not a contracts snapshot: contract m: wire q: a value of the wrong kind for type template',
  ],
  [
    'wire: valid values of all types',
    '{"format":"contracts-snapshot/2","contracts":{"m":{"role":"reader","version":"1.0.0","versionField":"contractVersion","legacyVersion":null,"extraFields":"refused","shape":{"kind":"string"},"wire":{"s":{"type":"string","value":"a"},"n":{"type":"number","value":1},"b":{"type":"boolean","value":false},"z":{"type":"null"},"t":{"type":"template","arity":0,"value":"k"}},"examples":[]}}}',
    'ok',
  ],
];
const outcome = (text: string): string => {
  try {
    parseSnapshot(text, 'peer');
    return 'ok';
  } catch (error) {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  }
};

describe('parseSnapshot: exact rejections', () => {
  it.each(SHAPES)('shape: %s', (_name, shape, expected) => {
    expect(
      outcome(JSON.stringify({ format: 'contracts-snapshot/2', contracts: { m: { ...ENTRY, shape } } })),
    ).toBe(expected);
  });

  it.each(DOCUMENTS)('document: %s', (_name, text, expected) => {
    expect(outcome(text)).toBe(expected);
  });
});
