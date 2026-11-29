import { z } from 'zod';

import type { Finding } from '../types/finding.type';
import { shapeFromZod } from '../zod/shape-from-zod';
import { compareShapes } from './compare-shapes';
import { diffShapes } from './diff-shapes';

/**
 * A table: a schema change × a direction × the expected verdict.
 *
 * "The writer changes" is the new writer shape against the previous reader shape
 * (what will break the old version reader); "the reader changes" is the previous
 * writer shape against the new reader shape (what will break the old version writer).
 * The expectation is exactly the list of `code path` violations, not "there is at least one": an extra
 * violation is as wrong as a missing one.
 */
const fields = {
  id: z.string(),
  proto: z.enum(['http', 'https']),
  port: z.number().int(),
  meta: z.object({ code: z.number() }).optional(),
  tags: z.array(z.string()),
};
const BASE = z.object(fields);

const verdict = (writer: z.ZodType, reader: z.ZodType, mode: 'compatible' | 'aligned' = 'compatible') => {
  const outcome = compareShapes(shapeFromZod(writer), shapeFromZod(reader), { contract: 't', mode });
  const codes = (findings: readonly Finding[]): string[] =>
    findings.map((finding) => `${finding.code} ${finding.path}`).sort();
  return {
    violations: codes(outcome.violations),
    notes: codes(outcome.notes),
    messages: outcome.violations.map((f) => f.message),
  };
};

interface Row {
  readonly change: string;
  readonly next: z.ZodType;
  /** Violations when "the writer changes" (writer in the new version → reader in the previous one). */
  readonly writerChanged: readonly string[];
  /** Violations when "the reader changes" (writer in the previous version → reader in the new one). */
  readonly readerChanged: readonly string[];
  /** Mirror mode is red on any shape change. */
  readonly mirror: boolean;
}

const ROWS: readonly Row[] = [
  {
    change: 'no changes',
    next: z.object({ ...fields }),
    writerChanged: [],
    readerChanged: [],
    mirror: false,
  },
  {
    change: 'a different field order and string set spelling',
    next: z.object({
      tags: fields.tags,
      port: fields.port,
      proto: z.union([z.literal('https'), z.literal('http')]),
      meta: fields.meta,
      id: fields.id,
    }),
    writerChanged: [],
    readerChanged: [],
    mirror: false,
  },
  {
    change: 'an optional field added',
    next: z.object({ ...fields, trace: z.string().optional() }),
    writerChanged: [],
    readerChanged: [],
    mirror: true,
  },
  {
    change: 'a required field added',
    next: z.object({ ...fields, trace: z.string() }),
    writerChanged: [],
    readerChanged: ['field-required-missing trace'],
    mirror: true,
  },
  {
    change: 'a field with a default value added',
    next: z.object({ ...fields, retries: z.number().default(3) }),
    writerChanged: [],
    readerChanged: [],
    mirror: true,
  },
  {
    change: 'a required field removed',
    next: z.object({ proto: fields.proto, port: fields.port, meta: fields.meta, tags: fields.tags }),
    writerChanged: ['field-required-missing id'],
    readerChanged: [],
    mirror: true,
  },
  {
    change: 'an optional field removed',
    next: z.object({ id: fields.id, proto: fields.proto, port: fields.port, tags: fields.tags }),
    writerChanged: [],
    readerChanged: [],
    mirror: true,
  },
  {
    change: 'required became optional',
    next: z.object({ ...fields, id: z.string().optional() }),
    writerChanged: ['field-may-be-missing id'],
    readerChanged: [],
    mirror: true,
  },
  {
    change: 'optional became required',
    next: z.object({ ...fields, meta: z.object({ code: z.number() }) }),
    writerChanged: [],
    readerChanged: ['field-may-be-missing meta'],
    mirror: true,
  },
  {
    change: 'the field type changed',
    next: z.object({ ...fields, port: z.string() }),
    writerChanged: ['type-changed port'],
    readerChanged: ['type-changed port'],
    mirror: true,
  },
  {
    change: 'the wire string set extended',
    next: z.object({ ...fields, proto: z.enum(['http', 'https', 'ftp']) }),
    writerChanged: ['wire-value-unknown proto'],
    readerChanged: [],
    mirror: true,
  },
  {
    change: 'the wire string set narrowed',
    next: z.object({ ...fields, proto: z.enum(['https']) }),
    writerChanged: [],
    readerChanged: ['wire-value-unknown proto'],
    mirror: true,
  },
  {
    change: 'the string set replaced by a free string',
    next: z.object({ ...fields, proto: z.string() }),
    writerChanged: ['wire-value-unknown proto'],
    readerChanged: [],
    mirror: true,
  },
  {
    change: 'a field renamed',
    next: z.object({
      taskId: fields.id,
      proto: fields.proto,
      port: fields.port,
      meta: fields.meta,
      tags: fields.tags,
    }),
    writerChanged: ['field-required-missing id'],
    readerChanged: ['field-required-missing taskId'],
    mirror: true,
  },
  {
    change: 'an integer became fractional',
    next: z.object({ ...fields, port: z.number() }),
    writerChanged: ['constraint-narrowed port'],
    readerChanged: [],
    mirror: true,
  },
  {
    change: 'a range added',
    next: z.object({ ...fields, port: z.number().int().min(1).max(65535) }),
    writerChanged: [],
    readerChanged: ['constraint-narrowed port'],
    mirror: true,
  },
  {
    change: 'a nested required field removed',
    next: z.object({ ...fields, meta: z.object({}).optional() }),
    writerChanged: ['field-required-missing meta.code'],
    readerChanged: [],
    mirror: true,
  },
  {
    change: 'an array element changed type',
    next: z.object({ ...fields, tags: z.array(z.number()) }),
    writerChanged: ['type-changed tags[]'],
    readerChanged: ['type-changed tags[]'],
    mirror: true,
  },
  {
    change: 'a field started to allow null',
    next: z.object({ ...fields, id: z.string().nullable() }),
    writerChanged: ['type-changed id'],
    readerChanged: [],
    mirror: true,
  },
  {
    change: 'the object became strict',
    next: z.strictObject({ ...fields }),
    writerChanged: [],
    readerChanged: [],
    mirror: true,
  },
];

describe('directional compatibility: the change table', () => {
  it.each(ROWS)('$change: the writer changes', ({ next, writerChanged }) => {
    expect(verdict(next, BASE).violations).toEqual([...writerChanged].sort());
  });

  it.each(ROWS)('$change: the reader changes', ({ next, readerChanged }) => {
    expect(verdict(BASE, next).violations).toEqual([...readerChanged].sort());
  });

  it.each(ROWS)('$change: mirror mode', ({ next, mirror }) => {
    const differences = diffShapes(shapeFromZod(BASE), shapeFromZod(next), { contract: 't' });
    expect(differences.length > 0).toBe(mirror);
  });

  it('the table sample did not degenerate: there are both green and red rows in both directions', () => {
    expect(ROWS.filter((row) => row.writerChanged.length > 0).length).toBeGreaterThanOrEqual(8);
    expect(ROWS.filter((row) => row.readerChanged.length > 0).length).toBeGreaterThanOrEqual(7);
    expect(
      ROWS.filter((row) => row.writerChanged.length === 0 && row.readerChanged.length === 0).length,
    ).toBeGreaterThanOrEqual(4);
  });
});

describe('compatibility: what will arrive but be lost', () => {
  const NEXT = z.object({ ...fields, trace: z.string().optional() });

  it('a new writer field at an old tolerant reader is a note, not a violation', () => {
    expect(verdict(NEXT, BASE)).toMatchObject({ violations: [], notes: ['field-unread trace'] });
  });

  it('a new optional reader field at an old writer is a note', () => {
    expect(verdict(BASE, NEXT)).toMatchObject({ violations: [], notes: ['field-unsent trace'] });
  });

  it('aligned mode: both are violations', () => {
    expect(verdict(NEXT, BASE, 'aligned').violations).toEqual(['field-unread trace']);
    expect(verdict(BASE, NEXT, 'aligned').violations).toEqual(['field-unsent trace']);
  });

  it('aligned: the reader may be more lenient than the writer, not stricter', () => {
    const softer = z.object({ ...fields, id: z.string().optional() });
    expect(verdict(BASE, softer, 'aligned').violations).toEqual([]);
    expect(verdict(softer, BASE, 'aligned').violations).toEqual(['field-may-be-missing id']);
  });

  it('a new writer field at a STRICT reader: the message will be rejected', () => {
    expect(verdict(NEXT, z.strictObject({ ...fields })).violations).toEqual(['field-rejected trace']);
  });

  it('an open writer at a strict reader is a violation, at an open one the types of the extra fields are compared', () => {
    const open = z.looseObject({ ...fields });
    expect(verdict(open, z.strictObject({ ...fields })).violations).toEqual(['open-to-strict {*}']);
    expect(
      verdict(z.object({ ...fields }).catchall(z.string()), z.object({ ...fields }).catchall(z.number()))
        .violations,
    ).toEqual(['type-changed {*}']);
    expect(verdict(open, BASE)).toMatchObject({ violations: [], notes: ['field-unread {*}'] });
  });

  it('a rename is hinted in the text', () => {
    const renamed = z.object({
      taskId: fields.id,
      proto: fields.proto,
      port: fields.port,
      meta: fields.meta,
      tags: fields.tags,
    });
    expect(verdict(renamed, BASE).messages.join('\n')).toContain('looks like a rename "id" ↔ "taskId"');
  });
});

describe('compatibility: unions and variants', () => {
  const variant = (kind: string, payload: z.ZodType) => z.object({ kind: z.literal(kind), payload });
  const OLD = z.discriminatedUnion('kind', [
    variant('found', z.array(z.string())),
    variant('done', z.object({ ok: z.boolean() })),
  ]);

  it('a new variant on the writer: the reader does not know it', () => {
    const next = z.discriminatedUnion('kind', [
      variant('found', z.array(z.string())),
      variant('done', z.object({ ok: z.boolean() })),
      variant('skipped', z.object({})),
    ]);
    expect(verdict(next, OLD).violations).toEqual(['wire-value-unknown kind']);
    expect(verdict(OLD, next).violations).toEqual([]);
  });

  it('a field inside a variant changed type: the path is inside the variant', () => {
    const next = z.discriminatedUnion('kind', [
      variant('found', z.array(z.number())),
      variant('done', z.object({ ok: z.boolean() })),
    ]);
    expect(verdict(next, OLD).violations).toEqual(['type-changed payload[]']);
  });

  it('a variant without a matching kind on the reader: union-option-unmatched', () => {
    expect(verdict(z.union([z.string(), z.number()]), z.union([z.string(), z.boolean()])).violations).toEqual(
      ['union-option-unmatched '],
    );
  });

  it('a literal diverged, a tuple is shorter, an unknown reader accepts everything', () => {
    expect(verdict(z.literal(1), z.literal(2)).violations).toEqual(['literal-changed ']);
    expect(verdict(z.tuple([z.string()]), z.tuple([z.string(), z.number()])).violations).toEqual([
      'tuple-length [1]',
    ]);
    expect(verdict(z.object({ a: z.number() }), z.unknown()).violations).toEqual([]);
    expect(verdict(z.unknown(), z.string()).violations).toEqual(['type-changed ']);
  });

  it('a string shorter than the reader ceiling passes, a longer one does not; the reader pattern and format are a narrowing', () => {
    expect(verdict(z.string().max(10), z.string().max(20)).violations).toEqual([]);
    expect(verdict(z.string().max(20), z.string().max(10)).violations).toEqual(['constraint-narrowed ']);
    expect(verdict(z.string(), z.string().regex(/^a/)).violations).toEqual(['constraint-narrowed ']);
    expect(verdict(z.string(), z.email()).violations).toEqual(['constraint-narrowed ']);
    expect(verdict(z.enum(['ab', 'ac']), z.string().regex(/^a/)).violations).toEqual([]);
    expect(verdict(z.enum(['ab', 'b']), z.string().regex(/^a/)).violations).toEqual(['constraint-narrowed ']);
  });

  it('record: the value and key types are compared', () => {
    expect(verdict(z.record(z.string(), z.number()), z.record(z.string(), z.string())).violations).toEqual([
      'type-changed {*}',
    ]);
    expect(verdict(z.object({ a: z.number() }), z.record(z.string(), z.number())).violations).toEqual([]);
  });
});
