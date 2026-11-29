import { z } from 'zod';

import { shapeFromZod } from '../zod/shape-from-zod';
import { compareShapes } from './compare-shapes';
import { diffShapes } from './diff-shapes';

/**
 * A differential comparison of the verdict with the real parse: every row has
 * a payload that the writer ACCEPTS and the reader after JSON REJECTS.
 * So "compatible" about this pair is a lie, and the verdict must be red
 * (a violation or "not proven") in all modes, including the mirror. First
 * the fixture itself is checked: without the forbidden case the row would prove
 * nothing.
 */
interface Row {
  readonly name: string;
  readonly writer: z.ZodType;
  readonly reader: z.ZodType;
  readonly payload: unknown;
}

const o = z.object;
const json = (value: unknown): unknown => {
  const text = JSON.stringify(value);
  return text === undefined ? undefined : JSON.parse(text);
};
const red = (outcome: unknown): boolean => {
  const { violations, unproven } = outcome as {
    readonly violations: readonly unknown[];
    readonly unproven?: readonly unknown[];
  };
  return violations.length + (unproven?.length ?? 0) > 0;
};
const green = (outcome: unknown): boolean => {
  const { violations, unproven } = outcome as {
    readonly violations: readonly unknown[];
    readonly unproven?: readonly unknown[];
  };
  return violations.length === 0 && (unproven?.length ?? 0) === 0;
};
const verdicts = (writer: z.ZodType, reader: z.ZodType) => {
  const w = shapeFromZod(writer, 'w');
  const r = shapeFromZod(reader, 'r');
  return {
    compatible: red(compareShapes(w, r, { contract: 'c', mode: 'compatible' })),
    aligned: red(compareShapes(w, r, { contract: 'c', mode: 'aligned' })),
    mirror: diffShapes(w, r, { contract: 'c' }).length > 0,
  };
};
const NativeNumeric = { A: 0, B: 1, 0: 'A', 1: 'B' } as const;

const ROWS: readonly Row[] = [
  // F1: coerce/preprocess on the reader does not mean "accepts anything".
  {
    name: 'preprocess on the reader',
    writer: z.number(),
    reader: z.preprocess((v) => v, z.string()),
    payload: 5,
  },
  {
    name: 'preprocess with trim and min',
    writer: z.string(),
    reader: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string().min(1)),
    payload: '  ',
  },
  { name: 'coerce.number against a string', writer: z.string(), reader: z.coerce.number(), payload: 'abc' },
  { name: 'coerce.number with min', writer: z.number(), reader: z.coerce.number().min(5), payload: 1 },
  { name: 'coerce.string with min', writer: z.string(), reader: z.coerce.string().min(3), payload: 'a' },
  // A writer with coerce puts the input on the wire as is: the string '5', not a number.
  { name: 'coerce on the writer', writer: z.coerce.number(), reader: z.number(), payload: '5' },
  // F2: the output of pipe/transform and rewriting checks.
  { name: 'trim, then min', writer: z.string().min(1), reader: z.string().trim().min(1), payload: ' ' },
  {
    name: 'toLowerCase, then regex',
    writer: z.string().regex(/^[A-Z]+$/),
    reader: z
      .string()
      .toLowerCase()
      .regex(/^[A-Z]+$/),
    payload: 'ABC',
  },
  {
    name: 'pipe output with min',
    writer: z.string(),
    reader: z.string().pipe(z.string().min(5)),
    payload: 'ab',
  },
  {
    name: 'transform → pipe(int)',
    writer: z.string(),
    reader: z.string().transform(Number).pipe(z.number().int()),
    payload: 'x',
  },
  { name: 'stringbool', writer: z.string(), reader: z.stringbool(), payload: 'maybe' },
  {
    name: 'transform with addIssue',
    writer: z.string(),
    reader: z.string().transform((s, ctx) => {
      if (s === 'bad') {
        ctx.addIssue({ code: 'custom', message: 'no' });
      }
      return s;
    }),
    payload: 'bad',
  },
  {
    name: 'refine on the reader',
    writer: z.string(),
    reader: z.string().refine((s) => s !== 'x'),
    payload: 'x',
  },
  {
    name: 'object refine on the reader',
    writer: o({ a: z.number(), b: z.number() }),
    reader: o({ a: z.number(), b: z.number() }).refine((v) => v.a < v.b),
    payload: { a: 2, b: 1 },
  },
  // F3: regex flags and format parameters.
  {
    name: 'regex flag i',
    writer: z.string().regex(/^[a-z]+$/i),
    reader: z.string().regex(/^[a-z]+$/),
    payload: 'ABC',
  },
  {
    name: 'regex flag m',
    writer: z.string().regex(/^a$/m),
    reader: z.string().regex(/^a$/),
    payload: 'b\na',
  },
  {
    name: 'regex flag y against enum',
    writer: z.enum(['ab']),
    reader: z.string().regex(/b/y),
    payload: 'ab',
  },
  {
    name: 'uuid against uuidv4',
    writer: z.uuid(),
    reader: z.uuidv4(),
    payload: '01890a5d-ac96-774b-bcce-b302099a8057',
  },
  {
    name: 'datetime offset',
    writer: z.iso.datetime({ offset: true }),
    reader: z.iso.datetime(),
    payload: '2020-01-01T00:00:00+02:00',
  },
  {
    name: 'datetime precision',
    writer: z.iso.datetime(),
    reader: z.iso.datetime({ precision: 0 }),
    payload: '2020-01-01T00:00:00.123Z',
  },
  {
    name: 'url protocol',
    writer: z.url(),
    reader: z.url({ protocol: /^https$/ }),
    payload: 'http://a.example',
  },
  {
    name: 'includes position',
    writer: z.string().includes('x'),
    reader: z.string().includes('x', { position: 3 }),
    payload: 'x',
  },
  {
    name: 'email with a custom expression',
    writer: z.email(),
    reader: z.email({ pattern: z.regexes.html5Email }),
    payload: 'a@b-.example',
  },
  {
    name: 'a format with a check function',
    writer: z.string(),
    reader: z.stringFormat('two-plus', (value) => value.length > 1),
    payload: 'a',
  },
  { name: 'float32', writer: z.number(), reader: z.float32(), payload: 1e39 },
  { name: 'int: safeint bounds', writer: z.number().multipleOf(1), reader: z.int(), payload: 2 ** 60 },
  // F4: records.
  {
    name: 'catchall against record',
    writer: o({}).catchall(z.string()),
    reader: z.record(z.string(), z.number()),
    payload: { x: 'y' },
  },
  {
    name: 'looseObject against record',
    writer: z.looseObject({}),
    reader: z.record(z.string(), z.number()),
    payload: { x: 'y' },
  },
  {
    name: 'looseObject against record(enum)',
    writer: z.looseObject({ a: z.number() }),
    reader: z.record(z.enum(['a']), z.number()),
    payload: { a: 1, b: 2 },
  },
  {
    name: 'object against an exhaustive record(enum)',
    writer: o({ a: z.number() }),
    reader: z.record(z.enum(['a', 'b']), z.number()),
    payload: { a: 1 },
  },
  {
    name: 'optional field against record(enum)',
    writer: o({ a: z.number().optional(), b: z.number() }),
    reader: z.record(z.enum(['a', 'b']), z.number()),
    payload: { b: 1 },
  },
  {
    name: 'record(enum) extended on the reader',
    writer: z.record(z.enum(['a', 'b']), z.number()),
    reader: z.record(z.enum(['a', 'b', 'c']), z.number()),
    payload: { a: 1, b: 2 },
  },
  {
    name: 'partialRecord against record',
    writer: z.partialRecord(z.enum(['a', 'b']), z.number()),
    reader: z.record(z.enum(['a', 'b']), z.number()),
    payload: { a: 1 },
  },
  {
    name: 'writer looseRecord',
    writer: z.looseRecord(z.string().regex(/^a/), z.number()),
    reader: z.record(z.string().regex(/^a/), z.number()),
    payload: { a1: 1, b: 'str' },
  },
  // Arrays: several length constraints, a tuple against an array.
  {
    name: 'min(3), then nonempty',
    writer: z.array(z.string()).min(1),
    reader: z.array(z.string()).min(3).nonempty(),
    payload: ['a'],
  },
  {
    name: 'max(2), then max(100)',
    writer: z.array(z.string()).max(100),
    reader: z.array(z.string()).max(2).max(100),
    payload: ['a', 'b', 'c'],
  },
  {
    name: 'tuple against an array with min',
    writer: z.tuple([z.string()]),
    reader: z.array(z.string()).min(2),
    payload: ['a'],
  },
  {
    name: 'tuple against an array with max',
    writer: z.tuple([z.string(), z.string(), z.string()]),
    reader: z.array(z.string()).max(2),
    payload: ['a', 'b', 'c'],
  },
  {
    name: 'max(2), then length(3) on a string',
    writer: z.string().length(3),
    reader: z.string().max(2).length(3),
    payload: 'abc',
  },
  // An open writer against an optional reader field.
  {
    name: 'writer looseObject against an optional field',
    writer: z.looseObject({ a: z.string() }),
    reader: o({ a: z.string(), b: z.string().optional() }),
    payload: { a: 'x', b: 1 },
  },
  {
    name: 'writer catchall against an optional field',
    writer: o({ a: z.string() }).catchall(z.number()),
    reader: o({ a: z.string(), b: z.string().optional() }),
    payload: { a: 'x', b: 1 },
  },
  // F7: Object.prototype field names.
  {
    name: 'the reader requires constructor',
    writer: o({}),
    reader: o({ constructor: z.string() }),
    payload: {},
  },
  {
    name: 'the reader requires toString',
    writer: o({ a: z.string() }),
    reader: o({ a: z.string(), toString: z.string() }),
    payload: { a: 'x' },
  },
  {
    name: 'the writer sends constructor to a strict reader',
    writer: o({ constructor: z.string().optional() }),
    reader: z.strictObject({}),
    payload: { constructor: 'x' },
  },
  // F8: xor.
  {
    name: 'xor with overlapping variants',
    writer: o({ a: z.string() }),
    reader: z.xor([o({ a: z.string() }), o({ a: z.string(), b: z.number().optional() })]),
    payload: { a: 'x' },
  },
  {
    name: 'xor against union (mirror)',
    writer: z.union([z.string(), z.string().min(1)]),
    reader: z.xor([z.string(), z.string().min(1)]),
    payload: 'abc',
  },
  // F9: a numeric native enum.
  { name: 'numeric native enum', writer: z.enum(['A', 'B']), reader: z.enum(NativeNumeric), payload: 'A' },
  // F10: JSON transport.
  { name: 'Date over JSON', writer: z.date(), reader: z.date(), payload: new Date(0) },
  {
    name: 'undefined in an array over JSON',
    writer: z.array(z.string().optional()),
    reader: z.array(z.string().optional()),
    payload: ['a', undefined],
  },
  {
    name: 'undefined in a tuple over JSON',
    writer: z.tuple([z.string(), z.number().optional()]),
    reader: z.tuple([z.string(), z.number().optional()]),
    payload: ['a', undefined],
  },
  // F19: an intersection of two catchalls.
  {
    name: 'an intersection of two catchalls on the reader',
    writer: z.looseObject({ a: z.string() }),
    reader: o({ a: z.string() }).catchall(z.number()).and(o({}).catchall(z.number())),
    payload: { a: 'x', c: 'str' },
  },
  {
    name: 'an intersection of a catchall and an ordinary object on the reader',
    writer: z.looseObject({ a: z.string(), b: z.string() }),
    reader: o({ a: z.string() })
      .catchall(z.number())
      .and(o({ b: z.string() })),
    payload: { a: 'x', b: 'y', c: 's' },
  },
  // Absence of a field: zod itself decides, not "the shape has undefined".
  {
    name: 'union with undefined: absence of the field',
    writer: o({}),
    reader: o({ a: z.union([z.string(), z.undefined()]) }),
    payload: {},
  },
  { name: 'unknown: absence of the field', writer: o({}), reader: o({ a: z.unknown() }), payload: {} },
];

describe('no false-green pairs: a writer payload rejected by the reader makes the verdict red', () => {
  it.each(ROWS.map((row) => [row.name, row] as const))('%s', (_name, row) => {
    expect({
      writerAccepts: row.writer.safeParse(row.payload).success,
      readerAcceptsJson: row.reader.safeParse(json(row.payload)).success,
    }).toEqual({ writerAccepts: true, readerAcceptsJson: false });
    expect(verdicts(row.writer, row.reader)).toEqual({ compatible: true, aligned: true, mirror: true });
  });

  it('the sample did not degenerate', () => {
    expect(ROWS.length).toBeGreaterThanOrEqual(45);
  });
});

/**
 * The other side: provably compatible stays green. Without these rows
 * the edit "everything unclear is red" would pass any check above.
 */
describe('provably compatible is green', () => {
  const PROVEN: ReadonlyArray<readonly [string, z.ZodType, z.ZodType]> = [
    [
      'coerce.number on the reader, the writer sends numbers within its bounds',
      z.number().min(6),
      z.coerce.number().min(5),
    ],
    ['coerce.string on the reader, the writer sends strings', z.string().min(4), z.coerce.string().min(3)],
    ['catch on the reader, the writer sends what the inner schema accepts', z.number(), z.number().catch(0)],
    [
      'pipe(string, string.min) on the reader: the constraints add up',
      z.string().min(6),
      z.string().pipe(z.string().min(5)),
    ],
    ['xor with disjoint variants', z.string(), z.xor([z.string(), z.number()])],
    [
      'object against record(enum) with the same keys',
      o({ a: z.number(), b: z.number() }),
      z.record(z.enum(['a', 'b']), z.number()),
    ],
    [
      'partialRecord against partialRecord',
      z.partialRecord(z.enum(['a']), z.number()),
      z.partialRecord(z.enum(['a']), z.number()),
    ],
    [
      'looseRecord on the reader accepts the writer record',
      z.record(z.string().regex(/^a/), z.number()),
      z.looseRecord(z.string().regex(/^a/), z.number()),
    ],
    ['writer Date over JSON is an ISO string for z.coerce.date()', z.date(), z.coerce.date()],
    ['writer Date over JSON is a string without constraints', z.date(), z.string()],
    ['regex with the same flags', z.string().regex(/^a/i), z.string().regex(/^a/i)],
    ['trim without checks after it', z.string().min(2), z.string().trim()],
    ['numeric native enum: numbers', z.union([z.literal(0), z.literal(1)]), z.enum(NativeNumeric)],
    ['a writer refine narrows what it sends', z.string().refine((s) => s.length > 0), z.string()],
    ['a reader catch field: the writer may not put it', o({}), o({ a: z.string().catch('x') })],
  ];
  it.each(PROVEN)('%s', (_name, writer, reader) => {
    const w = shapeFromZod(writer, 'w');
    const r = shapeFromZod(reader, 'r');
    expect(green(compareShapes(w, r, { contract: 'c', mode: 'compatible' }))).toBe(true);
  });
});
