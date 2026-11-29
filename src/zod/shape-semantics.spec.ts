import { z } from 'zod';

import { compareShapes } from '../compare/compare-shapes';
import { diffShapes } from '../compare/diff-shapes';
import { canonicalShape } from '../shape/canonical-shape';
import type { Shape } from '../types/shape.type';
import { formatDescriptor } from './format-descriptor';
import { shapeFromZod } from './shape-from-zod';

/**
 * Taking the shape from zod where the record used to lose meaning or bring extras:
 * the format expression (different between zod minors), the string length unit, chain
 * checks in the format record, the `when` condition, a custom `stringFormat`, normalization
 * (`trim`, `toLowerCase`) and default substitution, `z.json()`, `pipe` and
 * `coerce`, an intersection with `catchall`, an exclusive union.
 *
 * Where possible, the comparison verdict is checked against the real zod parse.
 */
const verdictOf = (writer: z.ZodType, reader: z.ZodType, mode: 'compatible' | 'aligned' = 'compatible') => {
  const outcome = compareShapes(shapeFromZod(writer), shapeFromZod(reader), { contract: 'c', mode });
  return outcome.violations.length > 0
    ? 'violation'
    : outcome.unproven.length > 0
      ? 'not proven'
      : 'compatible';
};
const shapeVerdict = (writer: Shape, reader: Shape) => {
  const outcome = compareShapes(writer, reader, { contract: 'c', mode: 'compatible' });
  return outcome.violations.length > 0
    ? 'violation'
    : outcome.unproven.length > 0
      ? 'not proven'
      : 'compatible';
};
const accepts = (schema: z.ZodType, value: unknown): boolean =>
  schema.safeParse(JSON.parse(JSON.stringify(value))).success;

describe('format: expression and chain checks', () => {
  it('the default format expression is in the record (it differs between zod minors)', () => {
    const shape = shapeFromZod(z.ulid()) as unknown as { formats: string[] };
    expect(shape.formats).toHaveLength(1);
    expect(shape.formats[0]).toMatch(/^ulid\{"pattern":"\/\^/);
  });

  it('one format with a different expression on the sides is "not proven", not "compatible"', () => {
    const writer: Shape = { kind: 'string', formats: ['ulid{"pattern":"/^[0-9A-Z]{26}$/"}'] };
    const reader: Shape = { kind: 'string', formats: ['ulid{"pattern":"/^[0-7][0-9A-Z]{25}$/"}'] };
    expect(shapeVerdict(writer, reader)).toBe('not proven');
    expect(shapeVerdict(writer, writer)).toBe('compatible');
    // Another format is still a violation.
    expect(shapeVerdict({ kind: 'string', formats: ['cuid{"pattern":"/x/"}'] }, reader)).toBe('violation');
  });

  it('a format that zod checks with a function carries the zod version', () => {
    const url = shapeFromZod(z.url()) as unknown as { formats: string[] };
    const version = (
      z.string() as unknown as { _zod: { version: { major: number; minor: number; patch: number } } }
    )._zod.version;
    expect(url.formats).toEqual([`url{"zod":"${version.major}.${version.minor}.${version.patch}"}`]);
    expect(
      shapeVerdict(
        { kind: 'string', formats: ['url{"zod":"4.4.3"}'] },
        { kind: 'string', formats: ['url{"zod":"4.6.5"}'] },
      ),
    ).toBe('not proven');
  });

  it('chain checks (max, length) do not leak into the format record', () => {
    const shape = shapeFromZod(z.email().max(255).min(3)) as unknown as {
      formats: string[];
      maxLength: number;
      minLength: number;
    };
    expect(shape.formats).toHaveLength(1);
    expect(shape.formats[0]).not.toMatch(/checks/);
    expect([shape.minLength, shape.maxLength]).toEqual([3, 255]);
    // The writer is stricter than the reader: compatible (it was: "format email{"checks":[{}]}, which the writer does not have").
    expect(verdictOf(z.email().max(255), z.email())).toBe('compatible');
    expect(verdictOf(z.uuid().length(36), z.uuid())).toBe('compatible');
    expect(verdictOf(z.url().max(2048), z.url())).toBe('compatible');
    expect(verdictOf(z.email(), z.email().max(255))).toBe('violation');
  });

  it('writer strings are checked by the reader format expression', () => {
    expect(verdictOf(z.enum(['x']), z.uuid())).toBe('violation');
    expect(verdictOf(z.enum(['00000000-0000-0000-0000-000000000000']), z.uuid())).toBe('compatible');
    expect(verdictOf(z.enum(['https://a.example']), z.url())).toBe('not proven');
  });

  it('a custom stringFormat with a built-in name is not equal to the built-in format', () => {
    const fn = shapeFromZod(z.stringFormat('uuid', () => true));
    expect(fn.kind).toBe('opaque');
    expect(
      verdictOf(
        z.stringFormat('uuid', () => true),
        z.uuid(),
      ),
    ).not.toBe('compatible');
    expect(accepts(z.uuid(), 'not-a-uuid')).toBe(false);
    expect(verdictOf(z.stringFormat('email', /.*/), z.email())).not.toBe('compatible');
  });

  it('a format function parameter is opaque and does not go into the record', () => {
    const tx = (): number => 1;
    expect(formatDescriptor({ type: 'string', check: 'string_format', format: 'email', tx })).toEqual({
      format: 'email',
      opaque: true,
    });
    expect(
      formatDescriptor({ type: 'string', check: 'string_format', format: 'email', marker: Symbol('m') }),
    ).toEqual({ format: 'email', opaque: true });
  });
});

describe('string length: UTF-16 units or code points', () => {
  it('the installed zod counts length as recorded in the snapshot', () => {
    const schema = z.string().min(3);
    const shape = shapeFromZod(schema) as { codePoints?: true };
    const twoEmoji = '\u{1F600}\u{1F600}';
    // 4 UTF-16 units and 2 code points: min(3) accepts only when counting units.
    expect(shape.codePoints === true).toBe(!schema.safeParse(twoEmoji).success);
  });

  it('the writer counts units, the reader code points: the bound is recalculated', () => {
    const units = (bounds: { minLength?: number; maxLength?: number }): Shape => ({
      kind: 'string',
      ...bounds,
    });
    const points = (bounds: { minLength?: number; maxLength?: number }): Shape => ({
      kind: 'string',
      ...bounds,
      codePoints: true,
    });
    // "😀😀" is 4 units and 2 points: a writer with min(3) in units sends it, a reader with min(3) in points rejects it.
    expect(shapeVerdict(units({ minLength: 3 }), points({ minLength: 3 }))).toBe('violation');
    expect(shapeVerdict(units({ minLength: 6 }), points({ minLength: 3 }))).toBe('compatible');
    // max: there are no more points than units.
    expect(shapeVerdict(units({ maxLength: 3 }), points({ maxLength: 3 }))).toBe('compatible');
    // A writer with max(2) in points sends "😀😀" (4 units): a reader with max(3) in units rejects it.
    expect(shapeVerdict(points({ maxLength: 2 }), units({ maxLength: 3 }))).toBe('violation');
    expect(shapeVerdict(points({ maxLength: 2 }), units({ maxLength: 4 }))).toBe('compatible');
    expect(shapeVerdict(points({ minLength: 3 }), units({ minLength: 3 }))).toBe('compatible');
  });

  it('writer strings are measured in the reader unit', () => {
    const emoji = '\u{1F600}';
    expect(
      shapeVerdict({ kind: 'enum', values: [emoji] }, { kind: 'string', maxLength: 1, codePoints: true }),
    ).toBe('compatible');
    expect(shapeVerdict({ kind: 'enum', values: [emoji] }, { kind: 'string', maxLength: 1 })).toBe(
      'violation',
    );
  });
});

describe('when condition: the check does not always apply', () => {
  it('string, number and array: the acceptance bound is without the conditional check', () => {
    expect(verdictOf(z.string().min(5, { when: () => false } as never), z.string().min(5))).not.toBe(
      'compatible',
    );
    expect(accepts(z.string().min(5, { when: () => false } as never), 'a')).toBe(true);
    expect(verdictOf(z.number().min(5, { when: () => false } as never), z.number().min(5))).not.toBe(
      'compatible',
    );
    expect(
      verdictOf(z.array(z.number()).min(2, { when: () => false } as never), z.array(z.number()).min(2)),
    ).not.toBe('compatible');
  });

  it('control: the zod default of length checks is not considered a condition', () => {
    expect(shapeFromZod(z.string().min(5))).toEqual(
      canonicalShape({
        kind: 'string',
        minLength: 5,
        ...(shapeFromZod(z.string().min(5)) as object),
      } as Shape),
    );
    expect(shapeFromZod(z.string().min(5)).kind).toBe('string');
    expect(verdictOf(z.string().min(5), z.string().min(5))).toBe('compatible');
    // A conditional check on the reader: a writer that fits into it is compatible (surely accepted).
    expect(verdictOf(z.string().min(5), z.string().min(5, { when: () => true } as never))).toBe('compatible');
  });
});

describe('normalization and default value: acceptance is exact, the mirror sees the output', () => {
  const reference = (schema: z.ZodType, values: readonly string[]) =>
    values.map((value) => schema.safeParse(value).success);

  it('trim().min(n)/max(n)/length(n) is an exact input pattern matching the zod parse', () => {
    const values = [
      '',
      ' ',
      '  a ',
      'a',
      ' ab ',
      '\tabc\n',
      'a b',
      '  ',
      '\u{1F600}',
      ' \u{1F600}\u{1F600} ',
      'abcd',
    ];
    for (const schema of [
      z.string().trim().min(1),
      z.string().trim().min(2),
      z.string().trim().min(3),
      z.string().trim().max(0),
      z.string().trim().max(1),
      z.string().trim().max(2),
      z.string().trim().length(2),
      z.string().min(1).trim().max(3),
    ]) {
      const shape = shapeFromZod(schema) as { kind: string; upper: Shape; exact?: true };
      expect(shape.kind).toBe('opaque');
      expect(shape.exact).toBe(true);
      const writer = (value: string): boolean =>
        shapeVerdict({ kind: 'enum', values: [value] }, shape as unknown as Shape) === 'compatible';
      expect(values.map(writer)).toEqual(reference(schema, values));
    }
  });

  it('the same built-in normalization on the sides is compatible (trim, toLowerCase, pipe into email)', () => {
    const idioms = [
      () => z.object({ a: z.string().trim().min(1) }),
      () => z.object({ a: z.string().trim().toLowerCase().pipe(z.email()) }),
      () => z.object({ a: z.email().toLowerCase() }),
      () =>
        z.object({
          a: z
            .string()
            .toLowerCase()
            .regex(/^[a-z]+$/),
        }),
      () => z.object({ a: z.coerce.number().min(1) }),
      () => z.object({ a: z.coerce.date() }),
      () => z.object({ a: z.string().default('x') }),
    ];
    for (const make of idioms) {
      expect(verdictOf(make(), make())).toBe('compatible');
      expect(verdictOf(make(), make(), 'aligned')).toBe('compatible');
      expect(diffShapes(shapeFromZod(make()), shapeFromZod(make()), { contract: 'c' })).toEqual([]);
    }
  });

  it('a different normalization on the sides is not compatible (toUpperCase against toLowerCase)', () => {
    expect(
      verdictOf(
        z
          .string()
          .toLowerCase()
          .regex(/^[a-z]+$/),
        z
          .string()
          .toUpperCase()
          .regex(/^[a-z]+$/),
      ),
    ).not.toBe('compatible');
    expect(
      accepts(
        z
          .string()
          .toUpperCase()
          .regex(/^[a-z]+$/),
        'a',
      ),
    ).toBe(false);
  });

  it('mirror: default with a different value and trim against no trim are a difference', () => {
    const differences = (left: z.ZodType, right: z.ZodType): string[] =>
      diffShapes(shapeFromZod(left), shapeFromZod(right), { contract: 'c' }).map((finding) => finding.code);
    expect(
      differences(z.object({ p: z.string().default('low') }), z.object({ p: z.string().default('high') })),
    ).toEqual(['mirror-difference']);
    expect(differences(z.object({ a: z.string().trim() }), z.object({ a: z.string() }))).toEqual([
      'mirror-difference',
    ]);
    expect(
      differences(z.object({ p: z.string().default('low') }), z.object({ p: z.string().default('low') })),
    ).toEqual([]);
    // A default function: identical copies do not prove the same output.
    const random = () => z.object({ id: z.string().default(() => String(Math.random())) });
    expect(differences(random(), random())).toEqual(['not-proven']);
    // The acceptance comparison does not make noise from it.
    expect(verdictOf(random(), random())).toBe('compatible');
  });

  it('a check after toUpperCase is not carried over to the input (ß → SS makes the string longer)', () => {
    const reader = z.string().toUpperCase().pipe(z.string().max(1));
    expect(accepts(reader, 'ß')).toBe(false);
    expect(verdictOf(z.string().max(1), reader)).not.toBe('compatible');
  });

  it('coerce at the pipe input: the output schema sees the coerced value (the reason says so)', () => {
    const shape = shapeFromZod(z.coerce.number().pipe(z.number().min(5))) as { kind: string; reason: string };
    expect(shape.kind).toBe('opaque');
    expect(shape.reason).toMatch(/transformed input/);
    expect(verdictOf(z.number().min(5), z.coerce.number().pipe(z.number().min(5)))).not.toBe('violation');
  });

  it('pipe into a schema that checks nothing: acceptance as for the input', () => {
    expect(
      shapeFromZod(
        z
          .string()
          .min(2)
          .pipe(z.unknown() as never),
      ),
    ).toEqual(shapeFromZod(z.string().min(2)));
  });
});

describe('other nodes', () => {
  it('z.json() is any JSON value, not a "recursive schema" rejection', () => {
    const shape = shapeFromZod(z.object({ a: z.json() })) as {
      fields: Record<string, { optional: boolean; shape: Shape }>;
    };
    expect(shape.fields.a).toEqual({ optional: false, shape: { kind: 'unknown' } });
    // Real recursion is still a rejection.
    const Tree: z.ZodType = z.lazy(() => z.object({ children: z.array(Tree) }));
    expect(() => shapeFromZod(Tree)).toThrow('a recursive schema');
  });

  it('lt(5).lt(3) is the bound 3 (stricter), not 5', () => {
    expect(shapeFromZod(z.number().lt(5).lt(3))).toEqual({ kind: 'number', exclusiveMaximum: 3 });
  });

  it('intersection: a field of one part against the catchall of the other is opaque, the fact is a rejection', () => {
    const reader = z.intersection(z.object({ a: z.string() }), z.object({}).catchall(z.number()));
    expect(shapeFromZod(reader).kind).toBe('opaque');
    expect(accepts(reader, { a: 'x' })).toBe(false);
    expect(verdictOf(z.object({ a: z.string() }), reader)).not.toBe('compatible');
    // Control: the same catchall is an exact shape.
    expect(
      shapeFromZod(z.intersection(z.object({ a: z.number() }), z.object({}).catchall(z.number()))).kind,
    ).toBe('object');
  });

  it('xor: the tag is optional in both variants, the variants overlap (opaque)', () => {
    const optionalTag = z.xor([
      z.object({ k: z.literal('a').optional(), x: z.string().optional() }),
      z.object({ k: z.literal('b').optional(), y: z.string().optional() }),
    ]);
    expect(shapeFromZod(optionalTag).kind).toBe('opaque');
    expect(optionalTag.safeParse({}).success).toBe(false);
    const requiredTag = z.xor([z.object({ k: z.literal('a') }), z.object({ k: z.literal('b') })]);
    expect(shapeFromZod(requiredTag).kind).toBe('union');
  });
});

describe('a union with "anything": acceptance is anything, the output depends on the variants', () => {
  const du = (tag: string) =>
    z.union([
      z.discriminatedUnion('k', [z.object({ k: z.literal(tag), v: z.string().optional() })]),
      z.unknown(),
    ]);
  const codes = (left: z.ZodType, right: z.ZodType): string[] =>
    diffShapes(shapeFromZod(left), shapeFromZod(right), { contract: 'c' }).map((finding) => finding.code);

  it('the mirror sees different object variants (a different output), identical ones without differences', () => {
    expect(du('p').parse({ k: 'p', d: 7 })).toEqual({ k: 'p' });
    expect(du('x').parse({ k: 'p', d: 7 })).toEqual({ k: 'p', d: 7 });
    expect(codes(du('p'), du('x'))).toEqual(['mirror-difference']);
    expect(codes(du('p'), du('p'))).toEqual([]);
    // Acceptance is anything: the directional comparison does not make noise.
    expect(verdictOf(z.string(), du('p'))).toBe('compatible');
  });

  it('tuple member unknown().optional() and unknown() are different copies', () => {
    expect(
      codes(z.tuple([z.unknown().optional()], z.boolean()), z.tuple([z.unknown()], z.boolean())),
    ).toContain('mirror-difference');
  });
});
