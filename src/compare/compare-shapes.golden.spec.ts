import type { Shape } from '../types/shape.type';
import { compareShapes } from './compare-shapes';

/**
 * A "golden" table: the exact outcome (code, path, TEXT) for every case. The expectations were written
 * by a generator from the built package and read by eye; a change of behaviour or of a finding text
 * must change this table deliberately.
 */

type Options = Omit<Parameters<typeof compareShapes>[2], 'contract' | 'mode'> & {
  readonly mode?: 'compatible' | 'aligned';
};
interface Expected {
  readonly violations: readonly string[];
  readonly unproven: readonly string[];
  readonly notes: readonly string[];
}
const CASES: ReadonlyArray<readonly [string, Shape, Shape, Options, Expected]> = [
  [
    'numbers: the same shape',
    { kind: 'number' },
    { kind: 'number' },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'numbers: integer reader',
    { kind: 'number' },
    { kind: 'number', integer: true },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: integers only, the writer may send fractions',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'numbers: stricter lower bound',
    { kind: 'number', minimum: 0 },
    { kind: 'number', minimum: 1 },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: lower bound ≥ 1, the writer has 0',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'numbers: lower bound, exclusive against inclusive',
    { kind: 'number', minimum: 1 },
    { kind: 'number', exclusiveMinimum: 1 },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: lower bound > 1, the writer has 1',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'numbers: exclusive on both',
    { kind: 'number', exclusiveMinimum: 1 },
    { kind: 'number', exclusiveMinimum: 1 },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'numbers: inclusive wider than the writer exclusive',
    { kind: 'number', exclusiveMinimum: 1 },
    { kind: 'number', minimum: 1 },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'numbers: both lower bounds on the writer, the exclusive one higher',
    { kind: 'number', minimum: 0, exclusiveMinimum: 2 },
    { kind: 'number', minimum: 1 },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'numbers: stricter upper bound',
    { kind: 'number', maximum: 10 },
    { kind: 'number', maximum: 5 },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: upper bound ≤ 5, the writer has 10',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'numbers: upper exclusive against inclusive',
    { kind: 'number', maximum: 5 },
    { kind: 'number', exclusiveMaximum: 5 },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: upper bound < 5, the writer has 5',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'numbers: both upper bounds on the writer, the exclusive one lower',
    { kind: 'number', maximum: 10, exclusiveMaximum: 3 },
    { kind: 'number', maximum: 5 },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'numbers: multiple of',
    { kind: 'number', multipleOf: 4 },
    { kind: 'number', multipleOf: 2 },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'numbers: multiple does not divide',
    { kind: 'number', multipleOf: 3 },
    { kind: 'number', multipleOf: 2 },
    {},
    {
      violations: ['constraint-narrowed  — root: the reader is stricter than the writer: multiple of 2'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'numbers: multiple on the reader, none on the writer',
    { kind: 'number' },
    { kind: 'number', multipleOf: 2 },
    {},
    {
      violations: ['constraint-narrowed  — root: the reader is stricter than the writer: multiple of 2'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'strings: length',
    { kind: 'string', minLength: 1, maxLength: 9 },
    { kind: 'string', minLength: 2, maxLength: 5 },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: length at least 2, the writer has 1; length at most 5, the writer has 9',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'strings: length without a ceiling on the writer',
    { kind: 'string' },
    { kind: 'string', maxLength: 5 },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: length at most 5, the writer has no ceiling',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'strings: pattern and format',
    { kind: 'string' },
    { kind: 'string', patterns: ['/^a/'], formats: ['email'] },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: pattern /^a/, which the writer does not have; format email, which the writer does not have',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'strings: the same pattern and format',
    { kind: 'string', patterns: ['/^a/'], formats: ['email'] },
    { kind: 'string', patterns: ['/^a/'], formats: ['email'] },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'enum against enum',
    { kind: 'enum', values: ['a', 'b'] },
    { kind: 'enum', values: ['a'] },
    {},
    {
      violations: ['wire-value-unknown  — root: the reader does not know the wire strings "b"'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'enum against a string with length and pattern',
    { kind: 'enum', values: ['ab', 'abc', 'x'] },
    { kind: 'string', minLength: 2, maxLength: 2, patterns: ['/^a/i'] },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: will not accept the strings "abc", "x"',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'enum against a string with a format',
    { kind: 'enum', values: ['a'] },
    { kind: 'string', formats: ['email'] },
    {},
    {
      violations: [],
      unproven: [
        'not-proven  — root: the reader checks the format email, and the snapshot cannot check the writer strings "a" against the format',
      ],
      notes: [],
    },
  ],
  [
    'enum against a pattern',
    { kind: 'enum', values: ['lock:1', 'x'] },
    { kind: 'template', pattern: '^lock:[\\s\\S]{0,}$' },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: pattern /^lock:[\\s\\S]{0,}$/ will not accept "x"',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'enum against a number',
    { kind: 'enum', values: ['a'] },
    { kind: 'number' },
    {},
    {
      violations: ['type-changed  — root: the writer sends string "a", the reader expects number'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'literal against literal',
    { kind: 'literal', value: 1 },
    { kind: 'literal', value: 2 },
    {},
    {
      violations: ['literal-changed  — root: the writer sends 1, the reader expects 2'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'literal true against boolean',
    { kind: 'literal', value: true },
    { kind: 'boolean' },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'literal against a number with a bound and a multiple',
    { kind: 'literal', value: 3 },
    { kind: 'number', minimum: 4, multipleOf: 2, integer: true },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: lower bound ≥ 4, the writer has 3; multiple of 2',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'fractional literal against integer',
    { kind: 'literal', value: 1.5 },
    { kind: 'number', integer: true },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: integers only, the writer may send fractions',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'literal against string',
    { kind: 'literal', value: 1 },
    { kind: 'string' },
    {},
    {
      violations: ['type-changed  — root: the writer sends literal 1, the reader expects string'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'string against enum',
    { kind: 'string' },
    { kind: 'enum', values: ['a'] },
    {},
    {
      violations: [
        'wire-value-unknown  — root: the writer may send any string, the reader accepts only string "a"',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'string against pattern',
    { kind: 'string' },
    { kind: 'template', pattern: '^x$' },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: pattern /^x$/, the writer may send any string',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'string against number',
    { kind: 'string' },
    { kind: 'number' },
    {},
    {
      violations: ['type-changed  — root: the writer sends string, the reader expects number'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'pattern against pattern',
    { kind: 'template', pattern: '^a$' },
    { kind: 'template', pattern: '^b$' },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: pattern /^b$/ instead of /^a$/',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'pattern against the same pattern',
    { kind: 'template', pattern: '^a$' },
    { kind: 'template', pattern: '^a$' },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'pattern against a string with a pattern',
    { kind: 'template', pattern: '^a$' },
    { kind: 'string', patterns: ['/^a$/'] },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'pattern against number',
    { kind: 'template', pattern: '^a$' },
    { kind: 'number' },
    {},
    {
      violations: ['type-changed  — root: the writer sends string matching /^a$/, the reader expects number'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'boolean against literal',
    { kind: 'boolean' },
    { kind: 'literal', value: true },
    {},
    {
      violations: ['constraint-narrowed  — root: the reader is stricter than the writer: accepts only true'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'boolean against string',
    { kind: 'boolean' },
    { kind: 'string' },
    {},
    {
      violations: ['type-changed  — root: the writer sends boolean, the reader expects string'],
      unproven: [],
      notes: [],
    },
  ],
  ['null against null', { kind: 'null' }, { kind: 'null' }, {}, { violations: [], unproven: [], notes: [] }],
  [
    'null against string',
    { kind: 'null' },
    { kind: 'string' },
    {},
    {
      violations: ['type-changed  — root: the writer sends null, the reader expects string'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'undefined against undefined',
    { kind: 'undefined' },
    { kind: 'undefined' },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'writer unknown against string',
    { kind: 'unknown' },
    { kind: 'string' },
    {},
    {
      violations: [
        'type-changed  — root: the writer does not describe the type (anything), the reader expects string',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'anything on the reader',
    { kind: 'string' },
    { kind: 'unknown' },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'never on the writer',
    { kind: 'never' },
    { kind: 'string' },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'bigint',
    { kind: 'bigint' },
    { kind: 'bigint' },
    {},
    {
      violations: ['json-lossy  — root: bigint does not survive JSON (JSON.stringify refuses)'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'Date against Date',
    { kind: 'date' },
    { kind: 'date' },
    {},
    {
      violations: [
        'json-lossy  — root: the reader expects Date, but over JSON a date travels as a string; z.date() will reject it (use z.coerce.date() or z.iso.datetime())',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'Date against string',
    { kind: 'date' },
    { kind: 'string' },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'Date against a string with a format: a year outside 0000–9999 is the extended year, not proven',
    { kind: 'date' },
    { kind: 'string', formats: ['datetime'] },
    {},
    {
      violations: [],
      unproven: [
        'not-proven  — root: the writer Date travels as a toISOString string (with a year outside 0000–9999 it is the extended year "+010000-…"), but the reader checks datetime: the snapshot does not prove that it will accept every date',
      ],
      notes: [],
    },
  ],
  [
    'string against Date',
    { kind: 'string' },
    { kind: 'date' },
    {},
    {
      violations: [
        'json-lossy  — root: the reader expects Date, but over JSON a date travels as a string; z.date() will reject it (use z.coerce.date() or z.iso.datetime())',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'object: a field dropped, a rename',
    {
      kind: 'object',
      fields: {
        a: { optional: false, shape: { kind: 'string' } },
        x: { optional: false, shape: { kind: 'number' } },
      },
      unknownKeys: 'strip',
    },
    {
      kind: 'object',
      fields: {
        a: { optional: false, shape: { kind: 'string' } },
        y: { optional: false, shape: { kind: 'number' } },
      },
      unknownKeys: 'strip',
    },
    {},
    {
      violations: [
        'field-required-missing y — "y": the reader requires the field, but the writer does not put it (looks like a rename "y" ↔ "x")',
      ],
      unproven: [],
      notes: [
        'field-unread x — "x": the writer puts a field that the reader does not know; it will be silently dropped (looks like a rename "x" ↔ "y")',
      ],
    },
  ],
  [
    'object: two similar fields, no hint',
    { kind: 'object', fields: { x: { optional: false, shape: { kind: 'number' } } }, unknownKeys: 'strip' },
    {
      kind: 'object',
      fields: {
        y: { optional: false, shape: { kind: 'number' } },
        z: { optional: true, shape: { kind: 'number' } },
      },
      unknownKeys: 'strip',
    },
    {},
    {
      violations: [
        'field-required-missing y — "y": the reader requires the field, but the writer does not put it (looks like a rename "y" ↔ "x")',
      ],
      unproven: [],
      notes: [
        'field-unread x — "x": the writer puts a field that the reader does not know; it will be silently dropped',
        'field-unsent z — "z": the reader reads an optional field, but the writer does not put it (looks like a rename "z" ↔ "x")',
      ],
    },
  ],
  [
    'object: required on the reader, the writer may omit it',
    { kind: 'object', fields: { a: { optional: true, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    {},
    {
      violations: ['field-may-be-missing a — "a": required for the reader, but the writer may omit it'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'object: strict reader',
    {
      kind: 'object',
      fields: {
        a: { optional: false, shape: { kind: 'string' } },
        b: { optional: false, shape: { kind: 'number' } },
      },
      unknownKeys: 'strip',
    },
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'reject' },
    {},
    {
      violations: [
        'field-rejected b — "b": the writer puts a field that the strict reader does not know; the message will be rejected',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'object: keep reader with a type',
    {
      kind: 'object',
      fields: {
        a: { optional: false, shape: { kind: 'string' } },
        b: { optional: false, shape: { kind: 'number' } },
      },
      unknownKeys: 'strip',
    },
    {
      kind: 'object',
      fields: { a: { optional: false, shape: { kind: 'string' } } },
      unknownKeys: 'keep',
      rest: { kind: 'string' },
    },
    {},
    {
      violations: ['type-changed b — "b": the writer sends number, the reader expects string'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'object: open writer against strict',
    { kind: 'object', fields: {}, unknownKeys: 'keep', rest: { kind: 'unknown' } },
    { kind: 'object', fields: {}, unknownKeys: 'reject' },
    {},
    {
      violations: [
        'open-to-strict {*} — root: the writer may put arbitrary fields, a strict reader will reject the message',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'object: open writer against open',
    { kind: 'object', fields: {}, unknownKeys: 'keep', rest: { kind: 'number' } },
    { kind: 'object', fields: {}, unknownKeys: 'keep', rest: { kind: 'string' } },
    {},
    {
      violations: ['type-changed {*} — "{*}": the writer sends number, the reader expects string'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'object: open writer against keep without rest',
    { kind: 'object', fields: {}, unknownKeys: 'keep', rest: { kind: 'number' } },
    { kind: 'object', fields: {}, unknownKeys: 'keep' },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'object: open writer without rest against an optional field',
    { kind: 'object', fields: {}, unknownKeys: 'keep' },
    { kind: 'object', fields: { b: { optional: true, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    {},
    {
      violations: [
        'type-changed b — "b": the writer does not describe the type (anything), the reader expects string',
      ],
      unproven: [],
      notes: ["field-unread {*} — root: the reader silently drops the writer's arbitrary fields"],
    },
  ],
  [
    'object: open writer against strip',
    {
      kind: 'object',
      fields: { a: { optional: false, shape: { kind: 'string' } } },
      unknownKeys: 'keep',
      rest: { kind: 'unknown' },
    },
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    {},
    {
      violations: [],
      unproven: [],
      notes: ["field-unread {*} — root: the reader silently drops the writer's arbitrary fields"],
    },
  ],
  [
    'object against record',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'number' } } }, unknownKeys: 'strip' },
    { kind: 'record', key: { kind: 'enum', values: ['a', 'b'] }, value: { kind: 'number' } },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'open object against record',
    { kind: 'object', fields: {}, unknownKeys: 'keep', rest: { kind: 'number' } },
    { kind: 'record', key: { kind: 'string', patterns: ['/^a/'] }, value: { kind: 'number' } },
    {},
    {
      violations: [
        'constraint-narrowed {key} — "{key}": the reader is stricter than the writer: pattern /^a/, which the writer does not have',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'object against number',
    { kind: 'object', fields: {}, unknownKeys: 'strip' },
    { kind: 'number' },
    {},
    {
      violations: ['type-changed  — root: the writer sends object {}, the reader expects number'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'record against record',
    { kind: 'record', key: { kind: 'string' }, value: { kind: 'number' } },
    { kind: 'record', key: { kind: 'string', minLength: 1 }, value: { kind: 'string' } },
    {},
    {
      violations: [
        'constraint-narrowed {key} — "{key}": the reader is stricter than the writer: length at least 1, the writer has 0',
        'type-changed {*} — "{*}": the writer sends number, the reader expects string',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'record against a keep object',
    { kind: 'record', key: { kind: 'string' }, value: { kind: 'number' } },
    {
      kind: 'object',
      fields: { a: { optional: true, shape: { kind: 'number' } } },
      unknownKeys: 'keep',
      rest: { kind: 'string' },
    },
    {},
    {
      violations: ['type-changed {*} — "{*}": the writer sends number, the reader expects string'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'record against a strip object',
    { kind: 'record', key: { kind: 'string' }, value: { kind: 'number' } },
    { kind: 'object', fields: { a: { optional: true, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    {},
    {
      violations: ['type-changed a — "a": the writer sends number, the reader expects string'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'record against a strict object',
    { kind: 'record', key: { kind: 'string' }, value: { kind: 'number' } },
    { kind: 'object', fields: { a: { optional: true, shape: { kind: 'number' } } }, unknownKeys: 'reject' },
    {},
    {
      violations: [
        'open-to-strict {*} — root: the writer record may carry any keys, a strict reader will reject the message',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'record against an object with a required field',
    { kind: 'record', key: { kind: 'string' }, value: { kind: 'number' } },
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'number' } } }, unknownKeys: 'strip' },
    {},
    {
      violations: ['type-changed  — root: the writer sends record number, the reader expects object {a}'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'arrays: bounds and element',
    { kind: 'array', element: { kind: 'number' }, minItems: 1, maxItems: 9 },
    { kind: 'array', element: { kind: 'string' }, minItems: 2, maxItems: 5 },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: at least 2 elements, the writer has 1; at most 5 elements, the writer has 9',
        'type-changed [] — "[]": the writer sends number, the reader expects string',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'array without a ceiling on the writer',
    { kind: 'array', element: { kind: 'number' } },
    { kind: 'array', element: { kind: 'number' }, maxItems: 3 },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: at most 3 elements, the writer has no ceiling',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'array against string',
    { kind: 'array', element: { kind: 'number' } },
    { kind: 'string' },
    {},
    {
      violations: ['type-changed  — root: the writer sends array number, the reader expects string'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'array with undefined against an array with null',
    { kind: 'array', element: { kind: 'union', options: [{ kind: 'number' }, { kind: 'undefined' }] } },
    { kind: 'array', element: { kind: 'union', options: [{ kind: 'number' }, { kind: 'null' }] } },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'array of one undefined',
    { kind: 'array', element: { kind: 'undefined' } },
    { kind: 'array', element: { kind: 'number' } },
    {},
    {
      violations: [
        'json-lossy [] — "[]": the writer may put undefined; over JSON it travels as null, and the reader will not accept null',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'tuple against array',
    {
      kind: 'tuple',
      items: [{ kind: 'number' }, { kind: 'union', options: [{ kind: 'string' }, { kind: 'undefined' }] }],
      rest: { kind: 'boolean' },
    },
    { kind: 'array', element: { kind: 'number' }, minItems: 3, maxItems: 5 },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: at least 3 elements, the writer tuple has from 1; at most 5 elements, the writer tuple has a rest without a ceiling',
        'type-changed [1] — "[1]": the writer sends string, the reader expects number',
        'json-lossy [1] — "[1]": the writer may put undefined; over JSON it travels as null, and the reader will not accept null',
        'type-changed [...] — "[...]": the writer sends boolean, the reader expects number',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'tuple with a rest against an array with a ceiling',
    { kind: 'tuple', items: [{ kind: 'number' }], rest: { kind: 'number' } },
    { kind: 'array', element: { kind: 'number' }, maxItems: 5 },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: at most 5 elements, the writer tuple has a rest without a ceiling',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'tuple: the writer is longer',
    { kind: 'tuple', items: [{ kind: 'number' }, { kind: 'number' }] },
    { kind: 'tuple', items: [{ kind: 'number' }] },
    {},
    {
      violations: ['tuple-length [1] — root: the writer may send 2 elements, the reader accepts at most 1'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'tuple: the reader requires more',
    { kind: 'tuple', items: [{ kind: 'number' }] },
    { kind: 'tuple', items: [{ kind: 'number' }, { kind: 'string' }] },
    {},
    {
      violations: ['tuple-length [1] — root: the reader requires at least 2 elements, the writer may send 1'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'tuple: the reader has an optional member',
    { kind: 'tuple', items: [{ kind: 'number' }] },
    {
      kind: 'tuple',
      items: [{ kind: 'number' }, { kind: 'union', options: [{ kind: 'string' }, { kind: 'undefined' }] }],
    },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'tuple: a rest on the writer, none on the reader',
    { kind: 'tuple', items: [{ kind: 'number' }], rest: { kind: 'string' } },
    { kind: 'tuple', items: [{ kind: 'number' }] },
    {},
    {
      violations: [
        'tuple-length [...] — root: the writer may send any number of elements, the reader accepts at most 1',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'tuple: rest against rest',
    { kind: 'tuple', items: [{ kind: 'number' }], rest: { kind: 'string' } },
    { kind: 'tuple', items: [{ kind: 'number' }], rest: { kind: 'number' } },
    {},
    {
      violations: ['type-changed [...] — "[...]": the writer sends string, the reader expects number'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'tuple: members against the reader rest',
    { kind: 'tuple', items: [{ kind: 'number' }, { kind: 'string' }] },
    { kind: 'tuple', items: [{ kind: 'number' }], rest: { kind: 'string' } },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'tuple against string',
    { kind: 'tuple', items: [{ kind: 'number' }] },
    { kind: 'string' },
    {},
    {
      violations: ['type-changed  — root: the writer sends tuple of 1, the reader expects string'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'writer union',
    { kind: 'union', options: [{ kind: 'string' }, { kind: 'number' }] },
    { kind: 'string' },
    {},
    {
      violations: ['type-changed  — root: the writer sends number, the reader expects string'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'enum against union',
    { kind: 'enum', values: ['a', 'b', 'c'] },
    {
      kind: 'union',
      options: [
        { kind: 'enum', values: ['a'] },
        { kind: 'string', minLength: 2 },
      ],
    },
    {},
    {
      violations: ['wire-value-unknown  — root: the reader does not know the wire strings "b", "c"'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'enum against a union with an opaque variant',
    { kind: 'enum', values: ['a', 'b'] },
    {
      kind: 'union',
      options: [
        { kind: 'enum', values: ['a'] },
        { kind: 'opaque', reason: 'transform', upper: { kind: 'string' } },
      ],
    },
    {},
    {
      violations: [],
      unproven: [
        'not-proven  — root: the reader is string (transform): what it will accept of "string "b"" the shape does not express; compatibility is not proven',
      ],
      notes: [],
    },
  ],
  [
    'object against a union by tag',
    {
      kind: 'object',
      fields: {
        t: { optional: false, shape: { kind: 'enum', values: ['a'] } },
        v: { optional: false, shape: { kind: 'string' } },
      },
      unknownKeys: 'strip',
    },
    {
      kind: 'union',
      options: [
        {
          kind: 'object',
          fields: {
            t: { optional: false, shape: { kind: 'enum', values: ['a'] } },
            v: { optional: false, shape: { kind: 'number' } },
          },
          unknownKeys: 'strip',
        },
        {
          kind: 'object',
          fields: { t: { optional: false, shape: { kind: 'enum', values: ['b'] } } },
          unknownKeys: 'strip',
        },
      ],
    },
    {},
    {
      violations: ['type-changed v — "v": the writer sends string, the reader expects number'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'object against a union: unknown tag',
    {
      kind: 'object',
      fields: { t: { optional: false, shape: { kind: 'enum', values: ['c'] } } },
      unknownKeys: 'strip',
    },
    {
      kind: 'union',
      options: [
        {
          kind: 'object',
          fields: { t: { optional: false, shape: { kind: 'enum', values: ['a'] } } },
          unknownKeys: 'strip',
        },
        {
          kind: 'object',
          fields: { t: { optional: false, shape: { kind: 'enum', values: ['b'] } } },
          unknownKeys: 'strip',
        },
      ],
    },
    {},
    {
      violations: ['wire-value-unknown t — "t": the reader does not know the variant "c"'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'object against a union: tag combination',
    {
      kind: 'object',
      fields: {
        p: { optional: false, shape: { kind: 'enum', values: ['1'] } },
        t: { optional: false, shape: { kind: 'enum', values: ['b'] } },
      },
      unknownKeys: 'strip',
    },
    {
      kind: 'union',
      options: [
        {
          kind: 'object',
          fields: {
            p: { optional: false, shape: { kind: 'enum', values: ['1'] } },
            t: { optional: false, shape: { kind: 'enum', values: ['a'] } },
          },
          unknownKeys: 'strip',
        },
        {
          kind: 'object',
          fields: {
            p: { optional: false, shape: { kind: 'enum', values: ['2'] } },
            t: { optional: false, shape: { kind: 'enum', values: ['b'] } },
          },
          unknownKeys: 'strip',
        },
      ],
    },
    {},
    {
      violations: [
        'union-option-unmatched  — root: the tag combination p="1", t="b" matches no reader variant, although it knows every string',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'object against a union without tags',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    {
      kind: 'union',
      options: [
        {
          kind: 'object',
          fields: { a: { optional: false, shape: { kind: 'number' } } },
          unknownKeys: 'strip',
        },
        {
          kind: 'object',
          fields: { b: { optional: false, shape: { kind: 'string' } } },
          unknownKeys: 'strip',
        },
      ],
    },
    {},
    {
      violations: [
        'union-option-unmatched  — root: tags (none) do not distinguish 2 reader variants, and none accepts the whole writer shape; the closest is the variant with violations: "a": the writer sends string, the reader expects number',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'object against a union without tags: accepted by the second one',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    {
      kind: 'union',
      options: [
        {
          kind: 'object',
          fields: { a: { optional: false, shape: { kind: 'number' } } },
          unknownKeys: 'strip',
        },
        {
          kind: 'object',
          fields: { a: { optional: false, shape: { kind: 'string' } } },
          unknownKeys: 'strip',
        },
      ],
    },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'object against a union with a keep variant and a record',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'number' } } }, unknownKeys: 'strip' },
    {
      kind: 'union',
      options: [
        {
          kind: 'object',
          fields: { b: { optional: false, shape: { kind: 'string' } } },
          unknownKeys: 'reject',
        },
        { kind: 'record', key: { kind: 'string' }, value: { kind: 'number' } },
      ],
    },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'object against a union with a record, the tag does not match',
    {
      kind: 'object',
      fields: { t: { optional: false, shape: { kind: 'enum', values: ['x'] } } },
      unknownKeys: 'strip',
    },
    {
      kind: 'union',
      options: [
        {
          kind: 'object',
          fields: { t: { optional: false, shape: { kind: 'enum', values: ['a'] } } },
          unknownKeys: 'strip',
        },
        {
          kind: 'object',
          fields: { t: { optional: false, shape: { kind: 'enum', values: ['b'] } } },
          unknownKeys: 'strip',
        },
        { kind: 'record', key: { kind: 'string' }, value: { kind: 'unknown' } },
      ],
    },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'number against a union: the closest of the same kind',
    { kind: 'number' },
    { kind: 'union', options: [{ kind: 'number', minimum: 1 }, { kind: 'string' }] },
    {},
    {
      violations: [
        'constraint-narrowed  — root: the reader is stricter than the writer: lower bound ≥ 1, the writer has no bound',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'number against a union of another kind',
    { kind: 'number' },
    { kind: 'union', options: [{ kind: 'string' }, { kind: 'boolean' }] },
    {},
    {
      violations: [
        'union-option-unmatched  — root: the writer sends number, no reader variant (boolean | string) accepts it',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'number against a union: an opaque variant',
    { kind: 'number' },
    {
      kind: 'union',
      options: [
        { kind: 'string' },
        { kind: 'opaque', reason: 'coerce', upper: { kind: 'unknown' }, lower: { kind: 'number' } },
      ],
    },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'opaque reader: fits into lower',
    { kind: 'number', minimum: 6 },
    { kind: 'opaque', reason: 'coerce', upper: { kind: 'unknown' }, lower: { kind: 'number', minimum: 5 } },
    {},
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'opaque reader: does not fit',
    { kind: 'string' },
    { kind: 'opaque', reason: 'coerce', upper: { kind: 'unknown' }, lower: { kind: 'number' } },
    {},
    {
      violations: [],
      unproven: [
        'not-proven  — root: the reader is anything (coerce): what it will accept of "string" the shape does not express (surely: number); compatibility is not proven',
      ],
      notes: [],
    },
  ],
  [
    'opaque reader: outside upper',
    { kind: 'number' },
    { kind: 'opaque', reason: 'transform', upper: { kind: 'string' } },
    {},
    {
      violations: ['type-changed  — root: the writer sends number, the reader expects string'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'opaque writer',
    { kind: 'opaque', reason: 'transform', upper: { kind: 'string' } },
    { kind: 'number' },
    {},
    {
      violations: ['type-changed  — root: the writer sends string, the reader expects number'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'the same opaque node, without sameSource',
    { kind: 'opaque', reason: 'transform', upper: { kind: 'string' } },
    { kind: 'opaque', reason: 'transform', upper: { kind: 'string' } },
    {},
    {
      violations: [],
      unproven: [
        'not-proven  — root: the reader is string (transform): what it will accept of "string" the shape does not express; compatibility is not proven',
      ],
      notes: [],
    },
  ],
  [
    'aligned: an extra writer field',
    {
      kind: 'object',
      fields: {
        a: { optional: false, shape: { kind: 'string' } },
        b: { optional: false, shape: { kind: 'string' } },
      },
      unknownKeys: 'strip',
    },
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    { mode: 'aligned' },
    {
      violations: [
        'field-unread b — "b": the writer puts a field that the reader does not know; it will be silently dropped',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'aligned: an optional reader field',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    {
      kind: 'object',
      fields: {
        a: { optional: false, shape: { kind: 'string' } },
        b: { optional: true, shape: { kind: 'string' } },
      },
      unknownKeys: 'strip',
    },
    { mode: 'aligned' },
    {
      violations: [
        'field-unsent b — "b": the reader reads an optional field, but the writer does not put it',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'aligned: open writer against strip',
    { kind: 'object', fields: {}, unknownKeys: 'keep', rest: { kind: 'unknown' } },
    { kind: 'object', fields: {}, unknownKeys: 'strip' },
    { mode: 'aligned' },
    {
      violations: ["field-unread {*} — root: the reader silently drops the writer's arbitrary fields"],
      unproven: [],
      notes: [],
    },
  ],
  [
    'kept: against strict',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'reject' },
    { writerExtraFields: 'kept' },
    {
      violations: [
        "open-to-strict {*} — root: the writer forwards fields outside the shape (unknownFields: 'keep'), a strict reader will reject a message with them",
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'refused: against strict, the twin without a finding',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'reject' },
    { writerExtraFields: 'refused' },
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'kept: against strip',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    { writerExtraFields: 'kept' },
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'kept: against keep with a type',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    {
      kind: 'object',
      fields: { a: { optional: false, shape: { kind: 'string' } } },
      unknownKeys: 'keep',
      rest: { kind: 'number' },
    },
    { writerExtraFields: 'kept' },
    {
      violations: [],
      unproven: [
        "not-proven {*} — root: the writer forwards fields outside the shape (unknownFields: 'keep'), but the reader checks extra fields as number",
      ],
      notes: [],
    },
  ],
  [
    'unchecked: against strict',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'reject' },
    { writerExtraFields: 'unchecked' },
    {
      violations: [
        'open-to-strict {*} — root: the writer is a TypeScript type: nothing rejects fields outside the shape, a strict reader will reject a message with them',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'unchecked: against strip',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    { writerExtraFields: 'unchecked' },
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'unchecked: a declared open writer: the policy adds no findings',
    {
      kind: 'object',
      fields: { a: { optional: false, shape: { kind: 'string' } } },
      unknownKeys: 'keep',
      rest: { kind: 'string' },
    },
    {
      kind: 'object',
      fields: { a: { optional: false, shape: { kind: 'string' } } },
      unknownKeys: 'keep',
      rest: { kind: 'string' },
    },
    { writerExtraFields: 'unchecked' },
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'unchecked: a strict writer sends nothing extra',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'reject' },
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'reject' },
    { writerExtraFields: 'unchecked' },
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'unchecked: against keep with a type',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    {
      kind: 'object',
      fields: { a: { optional: false, shape: { kind: 'string' } } },
      unknownKeys: 'keep',
      rest: { kind: 'number' },
    },
    { writerExtraFields: 'unchecked' },
    {
      violations: [],
      unproven: [
        'not-proven {*} — root: the writer is a TypeScript type: nothing rejects fields outside the shape, but the reader checks extra fields as number',
      ],
      notes: [],
    },
  ],
  [
    'unchecked: against keep without a type',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    {
      kind: 'object',
      fields: { a: { optional: false, shape: { kind: 'string' } } },
      unknownKeys: 'keep',
      rest: { kind: 'unknown' },
    },
    { writerExtraFields: 'unchecked' },
    { violations: [], unproven: [], notes: [] },
  ],
  [
    'unchecked: against an optional field',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
    {
      kind: 'object',
      fields: {
        a: { optional: false, shape: { kind: 'string' } },
        b: { optional: true, shape: { kind: 'number' } },
      },
      unknownKeys: 'strip',
    },
    { writerExtraFields: 'unchecked' },
    {
      violations: [],
      unproven: [
        'not-proven b — "b": the writer is a TypeScript type: nothing rejects fields outside the shape: a field with this name may come with any value, the reader expects number',
      ],
      notes: ['field-unsent b — "b": the reader reads an optional field, but the writer does not put it'],
    },
  ],
  [
    'kept: against record',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'number' } } }, unknownKeys: 'strip' },
    { kind: 'record', key: { kind: 'string' }, value: { kind: 'number' } },
    { writerExtraFields: 'kept' },
    {
      violations: [],
      unproven: [
        "not-proven {*} — root: the writer forwards fields outside the shape (unknownFields: 'keep'), and the record reader will check each one",
      ],
      notes: [],
    },
  ],
  [
    'sameSource: the same opaque node',
    { kind: 'opaque', reason: 'transform', upper: { kind: 'string' } },
    { kind: 'opaque', reason: 'transform', upper: { kind: 'string' } },
    { sameSource: true },
    {
      violations: [],
      unproven: [],
      notes: [
        'not-proven  — root: string (transform) is the same in both versions; the snapshot does not see a change of the function itself',
      ],
    },
  ],
  [
    'sameSource: a different opaque node',
    { kind: 'opaque', reason: 'refine', upper: { kind: 'string', maxLength: 3 } },
    { kind: 'opaque', reason: 'refine', upper: { kind: 'string' } },
    { sameSource: true },
    {
      violations: [],
      unproven: [
        'not-proven  — root: the reader is string (refine): what it will accept of "string" the shape does not express; compatibility is not proven',
      ],
      notes: [],
    },
  ],
  [
    'sameSource: an opaque node that differs only in the reason text is the same node',
    { kind: 'opaque', reason: 'codec (stringbool)', upper: { kind: 'string' } },
    { kind: 'opaque', reason: 'stringbool: codec', upper: { kind: 'string' } },
    { sameSource: true },
    {
      violations: [],
      unproven: [],
      notes: [
        'not-proven  — root: string (stringbool: codec) is the same in both versions; the snapshot does not see a change of the function itself',
      ],
    },
  ],
];

describe('compareShapes: exact findings', () => {
  it.each(CASES)('%s', (_name, writer, reader, options, expected) => {
    const result = compareShapes(writer, reader, { contract: 'c', mode: 'compatible', ...options });
    const line = (finding: { code: string; path: string; message: string }): string =>
      `${finding.code} ${finding.path} — ${finding.message}`;
    expect({
      violations: result.violations.map(line),
      unproven: result.unproven.map(line),
      notes: result.notes.map(line),
    }).toEqual(expected);
  });
});
