import { z } from 'zod';

import { FINDING_CODE } from '../constants/finding-code.constant';
import { defineContract } from '../runtime/define-contract';
import { createSnapshot } from '../snapshot/create-snapshot';
import type { Shape } from '../types/shape.type';
import { shapeFromZod } from '../zod/shape-from-zod';
import { checkEvolution } from './check-evolution';
import { compareShapes } from './compare-shapes';
import { compareSnapshots } from './compare-snapshots';
import { diffShapes } from './diff-shapes';
import { validateAgainstShape } from './validate-against-shape';

/**
 * Comparison edges where the verdict diverged from the real zod parse: tuples
 * (the rest, optional members, lengths), a date after year 9999, the first
 * matching union variant, record values `undefined`, the reason text
 * of an opaque node, a TypeScript writer number. Every "compatible"
 * is checked against the fact `safeParse(JSON(payload))`.
 */
type Mode = 'compatible' | 'aligned';
const outcomeOf = (writer: Shape, reader: Shape, mode: Mode = 'compatible', extra?: 'unchecked') =>
  compareShapes(writer, reader, {
    contract: 'c',
    mode,
    ...(extra === undefined ? {} : { writerExtraFields: extra }),
  });
const verdict = (writer: Shape, reader: Shape, mode: Mode = 'compatible'): string => {
  const outcome = outcomeOf(writer, reader, mode);
  return outcome.violations.length > 0
    ? 'violation'
    : outcome.unproven.length > 0
      ? 'not proven'
      : 'compatible';
};
const zodVerdict = (writer: z.ZodType, reader: z.ZodType, mode: Mode = 'compatible') =>
  verdict(shapeFromZod(writer), shapeFromZod(reader), mode);
const accepted = (schema: z.ZodType, value: unknown): boolean =>
  schema.safeParse(JSON.parse(JSON.stringify(value))).success;

describe('tuples: lengths and positions the writer may send', () => {
  it('the writer rest against an optional reader member', () => {
    const writer = z.tuple([z.string()], z.number());
    const reader = z.tuple([z.string(), z.string().optional()], z.number());
    expect(accepted(reader, ['a', 1])).toBe(false);
    expect(zodVerdict(writer, reader)).toBe('violation');
  });

  it('an optional last writer member against a required one on the reader', () => {
    const writer = z.tuple([z.null().optional()]);
    const reader = z.tuple([z.null()]);
    expect(writer.safeParse([]).success).toBe(true);
    expect(accepted(reader, [])).toBe(false);
    expect(zodVerdict(writer, reader)).toBe('violation');
  });

  it('an extra reader member that the writer does not send is not silently "compatible"', () => {
    const reader = z.tuple([z.string(), z.unknown().pipe(z.boolean())]);
    expect(accepted(reader, ['a'])).toBe(false);
    expect(zodVerdict(z.tuple([z.string()]), reader)).not.toBe('compatible');
  });

  it('control: optional reader members beyond the writer length are compatible', () => {
    const reader = z.tuple([z.string(), z.number().optional()]);
    expect(accepted(reader, ['a'])).toBe(true);
    expect(zodVerdict(z.tuple([z.string()]), reader)).toBe('compatible');
    expect(zodVerdict(z.tuple([z.string(), z.number()]), z.tuple([z.string()], z.number()))).toBe(
      'compatible',
    );
  });

  it('the writer is longer than the reader accepts: a tuple-length violation', () => {
    const outcome = outcomeOf(
      shapeFromZod(z.tuple([z.string(), z.number()])),
      shapeFromZod(z.tuple([z.string()])),
    );
    expect(outcome.violations.map((finding) => finding.code)).toEqual([FINDING_CODE.tupleLength]);
  });
});

describe('writer date over JSON', () => {
  it('a year outside 0000–9999 gives the extended year: against z.iso.datetime() it is not "compatible"', () => {
    const reader = z.iso.datetime();
    expect(accepted(reader, new Date(8.64e15))).toBe(false);
    expect(zodVerdict(z.date(), reader)).toBe('not proven');
  });

  it('control: a string without constraints and coerce.date accept any date', () => {
    expect(zodVerdict(z.date(), z.string())).toBe('compatible');
    expect(zodVerdict(z.date(), z.coerce.date())).toBe('compatible');
    expect(zodVerdict(z.iso.datetime(), z.coerce.date())).toBe('compatible');
    expect(zodVerdict(z.date(), z.string().max(10))).toBe('violation');
  });

  it('date against date (z.date) is json-lossy, including in a union with null', () => {
    const codes = (reader: z.ZodType): string[] =>
      outcomeOf(shapeFromZod(z.date()), shapeFromZod(reader)).violations.map((finding) => finding.code);
    expect(codes(z.date())).toEqual([FINDING_CODE.jsonLossy]);
    expect(codes(z.date().nullable())).toEqual([FINDING_CODE.jsonLossy]);
  });
});

describe('reader union: zod returns the first matching variant', () => {
  const writer = z.object({ a: z.string(), b: z.number() });
  const reader = z.union([z.object({ a: z.string() }), z.object({ a: z.string(), b: z.number() })]);

  it('aligned: a subset variant will drop b: not proven', () => {
    expect(reader.parse({ a: 'x', b: 1 })).toEqual({ a: 'x' });
    expect(zodVerdict(writer, reader, 'aligned')).toBe('not proven');
  });

  it('compatible: the same is a field-unread note, the verdict is green', () => {
    const outcome = outcomeOf(shapeFromZod(writer), shapeFromZod(reader));
    expect([outcome.violations.length, outcome.unproven.length]).toEqual([0, 0]);
    expect(outcome.notes.map((finding) => finding.code)).toContain(FINDING_CODE.fieldUnread);
  });

  it('control: a discriminated union chooses by the tag, without doubt', () => {
    const tagged = z.discriminatedUnion('t', [
      z.object({ t: z.literal('a'), x: z.string() }),
      z.object({ t: z.literal('b'), x: z.string(), y: z.number() }),
    ]);
    expect(zodVerdict(z.object({ t: z.literal('b'), x: z.string(), y: z.number() }), tagged, 'aligned')).toBe(
      'compatible',
    );
  });
});

describe('literals, records, arrays and objects against other kinds', () => {
  it('literal true against a string is type-changed (not only boolean accepts true)', () => {
    expect(
      outcomeOf(shapeFromZod(z.literal(true)), shapeFromZod(z.string())).violations.map((f) => f.code),
    ).toEqual([FINDING_CODE.typeChanged]);
    expect(zodVerdict(z.literal(true), z.boolean())).toBe('compatible');
  });

  it('a writer record against an object with a required field is a violation', () => {
    const reader = z.object({ a: z.number(), b: z.number().optional() });
    expect(accepted(reader, {})).toBe(false);
    expect(zodVerdict(z.record(z.string(), z.number()), reader)).toBe('violation');
    expect(zodVerdict(z.record(z.string(), z.number()), z.object({ b: z.number().optional() }))).toBe(
      'compatible',
    );
  });

  it('a writer object against a record: every field as a record value', () => {
    const reader = z.record(z.string(), z.number());
    expect(accepted(reader, { a: 'x' })).toBe(false);
    expect(zodVerdict(z.object({ a: z.string() }), reader)).toBe('violation');
    expect(zodVerdict(z.object({ a: z.number() }), reader)).toBe('compatible');
  });

  it('array: writer min(3) against reader min(2) is compatible, min(1) against min(2) is a violation', () => {
    expect(zodVerdict(z.array(z.number()).min(3), z.array(z.number()).min(2))).toBe('compatible');
    expect(zodVerdict(z.array(z.number()).min(1), z.array(z.number()).min(2))).toBe('violation');
  });

  it('a record value undefined disappears over JSON: not a violation', () => {
    const reader = z.record(z.string(), z.string());
    expect(accepted(reader, { a: 'x', b: undefined })).toBe(true);
    expect(zodVerdict(z.record(z.string(), z.string().optional()), reader)).toBe('compatible');
    expect(zodVerdict(z.object({ a: z.string() }).catchall(z.string().optional()), reader)).toBe(
      'compatible',
    );
  });
});

describe('writer example against the reader shape', () => {
  it('a number below the reader minimum is an issue with a path', () => {
    expect(validateAgainstShape({ a: 1 }, shapeFromZod(z.object({ a: z.number().min(5) })))).toEqual([
      { path: 'a', message: 'less than 5' },
    ]);
    expect(validateAgainstShape({ a: 5 }, shapeFromZod(z.object({ a: z.number().min(5) })))).toEqual([]);
  });
});

describe('mirror: tuples are compared by members', () => {
  it('[string] against [number]: a difference on the member', () => {
    expect(
      diffShapes(shapeFromZod(z.tuple([z.string()])), shapeFromZod(z.tuple([z.number()])), {
        contract: 'c',
      }).map((finding) => `${finding.code} ${finding.path}`),
    ).toEqual(['mirror-difference [0]']);
  });
});

describe('the reason text of an opaque node is not a contract change', () => {
  const opaque = (reason: string): Shape => ({
    kind: 'object',
    unknownKeys: 'strip',
    fields: { a: { optional: false, shape: { kind: 'opaque', reason, upper: { kind: 'string' } } } },
  });
  const document = (reason: string, version = '1.0.0') => ({
    format: 'contracts-snapshot/2' as const,
    contracts: {
      c: {
        role: 'both' as const,
        version,
        versionField: 'contractVersion',
        legacyVersion: null,
        extraFields: 'refused' as const,
        shape: opaque(reason),
        wire: {},
        examples: [],
      },
    },
  });

  it('checkEvolution: a different reason wording gives neither version-not-bumped nor not-proven', () => {
    const verdictAfter = checkEvolution(document('codec (stringbool)'), document('stringbool: codec'));
    expect([verdictAfter.violations, verdictAfter.unproven]).toEqual([[], []]);
  });

  it('control: the bound changed: version-not-bumped', () => {
    const changed = document('x');
    const next = {
      ...changed,
      contracts: {
        c: {
          ...changed.contracts.c,
          shape: { ...opaque('x'), unknownKeys: 'reject' as const },
        },
      },
    };
    expect(checkEvolution(changed, next).violations.map((finding) => finding.code)).toContain(
      FINDING_CODE.versionNotBumped,
    );
  });

  it('mirror: the copies differ only in the reason text: no mirror-difference', () => {
    expect(diffShapes(opaque('a'), opaque('b'), { contract: 'c' }).map((finding) => finding.code)).toEqual([
      'not-proven',
      'not-proven',
    ]);
  });
});

describe('the writer is a TypeScript type: number allows NaN', () => {
  it('a json-lossy note against a number reader, the verdict is not spoiled', () => {
    const outcome = outcomeOf({ kind: 'number' }, { kind: 'number' }, 'compatible', 'unchecked');
    expect([outcome.violations.length, outcome.unproven.length]).toEqual([0, 0]);
    expect(outcome.notes.map((finding) => finding.code)).toEqual([FINDING_CODE.jsonLossy]);
    expect(outcomeOf({ kind: 'number' }, { kind: 'number' }).notes).toEqual([]);
  });
});

describe('snapshots of two sides: the comparison is still addressed', () => {
  it('compareSnapshots with identical contracts is compatible, without noise from the version field', () => {
    const contract = () =>
      defineContract({
        name: 'c',
        version: '1.0.0',
        schema: z.object({ a: z.string(), n: z.number().optional() }),
      });
    const verdictBoth = compareSnapshots(
      createSnapshot({ writes: [contract()] }),
      createSnapshot({ reads: [contract()] }),
      { mode: 'aligned' },
    );
    expect([verdictBoth.violations, verdictBoth.unproven, verdictBoth.notes]).toEqual([[], [], []]);
  });
});

describe('the same record does not prove the same behaviour if there is a function inside', () => {
  it('default around transform in both copies is not "compatible" by record', () => {
    const make = () =>
      z.object({
        a: z
          .string()
          .transform((value) => value.length)
          .default(1 as never),
      });
    expect(zodVerdict(make(), make())).not.toBe('compatible');
  });

  it('default around z.unknown().pipe(union): the union itself is compared', () => {
    const du = (tags: readonly string[]) =>
      z.discriminatedUnion(
        'k',
        tags.map((tag) => z.object({ k: z.literal(tag) })) as unknown as [z.ZodObject, z.ZodObject],
      );
    const writer = z.object({
      a: z
        .unknown()
        .pipe(du(['p', 'q', 'r']))
        .default({ k: 'p' } as never),
    });
    const reader = z.object({
      a: z
        .unknown()
        .pipe(du(['p', 'q']))
        .default({ k: 'p' } as never),
    });
    expect(accepted(reader, { a: { k: 'r' } })).toBe(false);
    expect(zodVerdict(writer, reader)).toBe('violation');
  });
});

describe('the required tuple length follows the zod behaviour, not whether a member accepts undefined', () => {
  it('[unknown?] against [unknown] and against an array of one: the writer may send []', () => {
    const writer = z.tuple([z.unknown().optional()]);
    expect(writer.safeParse([]).success).toBe(true);
    expect(accepted(z.tuple([z.unknown()]), [])).toBe(z.tuple([z.unknown()]).safeParse([]).success);
    if (!z.tuple([z.unknown()]).safeParse([]).success) {
      expect(zodVerdict(writer, z.tuple([z.unknown()]))).toBe('violation');
    }
    expect(zodVerdict(writer, z.array(z.unknown()).min(1).max(1))).toBe('violation');
    expect(zodVerdict(writer, writer)).toBe('compatible');
  });

  it('[unknown] with a rest is accepted by zod even empty: the writer may send [], a reader with min(1) rejects it', () => {
    const writer = z.tuple([z.unknown()], z.boolean());
    expect(writer.safeParse([]).success).toBe(true);
    expect(accepted(z.array(z.unknown()).min(1), [])).toBe(false);
    expect(zodVerdict(writer, z.array(z.unknown()).min(1))).toBe('violation');
  });

  it('an example shorter than required is an issue', () => {
    expect(validateAgainstShape([], shapeFromZod(z.tuple([z.unknown()])))).toEqual(
      z.tuple([z.unknown()]).safeParse([]).success
        ? []
        : [{ path: '', message: '0 elements, the tuple requires at least 1' }],
    );
  });
});

describe('a format with an expression is checked by an example too', () => {
  it('a string that does not pass the uuid expression is an example issue', () => {
    expect(validateAgainstShape('x1', shapeFromZod(z.uuid())).map((issue) => issue.message)).toEqual([
      'does not pass format uuid',
    ]);
    expect(validateAgainstShape('00000000-0000-0000-0000-000000000000', shapeFromZod(z.uuid()))).toEqual([]);
  });
});
