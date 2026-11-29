import { z } from 'zod';

import { validateAgainstShape } from '../compare/validate-against-shape';
import { ContractDefinitionError } from '../errors/contract-definition.error';
import { SnapshotFormatError } from '../errors/snapshot-format.error';
import { defineContract } from '../runtime/define-contract';
import { wireFromValues } from '../wire/wire-from-values';
import { shapeFromZod } from '../zod/shape-from-zod';
import { assertShape } from './assert-shape';
import { createSnapshot } from './create-snapshot';
import { parseSnapshot } from './parse-snapshot';
import { serializeSnapshot } from './serialize-snapshot';

/**
 * The snapshot format and what must hold in it: the unfamiliar is a rejection, not
 * a silent skip; whether a field is required follows the installed zod in
 * practice, not derived from internal flags that change from minor to
 * minor.
 */
describe('snapshot format', () => {
  it('an unfamiliar shape node key is a rejection: new semantics is not skipped silently', () => {
    expect(() =>
      assertShape({ kind: 'union', options: [{ kind: 'string' }], exclusive: true }, 'peer', ''),
    ).toThrow(SnapshotFormatError);
    expect(() => assertShape({ kind: 'string', patterns: ['^a'], flags: 'i' }, 'peer', '')).toThrow(
      SnapshotFormatError,
    );
  });

  it('a pattern that is not a literal or does not compile is a rejection at parsing, not a comparison crash', () => {
    expect(() => assertShape({ kind: 'string', patterns: ['/(/'] }, 'peer', '')).toThrow(SnapshotFormatError);
  });

  it('a snapshot of the former format is a rejection saying what to rebuild', () => {
    const text = JSON.stringify({ format: 'contracts-snapshot/1', contracts: {} });
    expect(() => parseSnapshot(text, 'peer')).toThrow(/rebuild/);
  });

  it('our side snapshot survives its own parsing', () => {
    const contract = defineContract({
      name: 'c',
      version: '1.0.0',
      schema: z.object({ a: z.coerce.number(), b: z.string().regex(/x/i), c: z.string().refine(Boolean) }),
    });
    const document = createSnapshot({ writes: [contract] });
    expect(parseSnapshot(serializeSnapshot(document), 'self')).toEqual(document);
  });
});

describe('whether a field is required follows the installed zod', () => {
  const CASES: ReadonlyArray<readonly [string, z.ZodType]> = [
    ['optional', z.string().optional()],
    ['default', z.string().default('x')],
    ['catch', z.string().catch('x')],
    ['nullish', z.string().nullish()],
    ['coerce.string', z.coerce.string()],
    ['coerce.number', z.coerce.number()],
    ['preprocess with a substitution', z.preprocess((value) => value ?? 'd', z.string())],
    ['preprocess without a substitution', z.preprocess((value) => value, z.string())],
    ['union with undefined', z.union([z.string(), z.undefined()])],
    ['unknown', z.unknown()],
    ['undefined', z.undefined()],
    ['optional + pipe into a required one', z.string().optional().pipe(z.string())],
    ['exactOptional', z.string().exactOptional()],
  ];
  it.each(CASES)(
    '%s: optional in the snapshot ⇔ zod accepts an object without the field',
    (_name, schema) => {
      const shape = shapeFromZod(z.object({ a: schema })) as unknown as {
        fields: { a: { optional: boolean } };
      };
      expect(shape.fields.a.optional).toBe(z.object({ a: schema }).safeParse({}).success);
    },
  );
});

describe('checking an example against the snapshot', () => {
  it('a pattern is checked with its flags: /^a$/i accepts "A"', () => {
    expect(validateAgainstShape('A', shapeFromZod(z.string().regex(/^a$/i)))).toEqual([]);
    expect(validateAgainstShape('A', shapeFromZod(z.string().regex(/^a$/)))).not.toEqual([]);
  });

  it('a constructor field absent from the example gives "a required field is missing"', () => {
    expect(validateAgainstShape({}, shapeFromZod(z.object({ constructor: z.string() })))).toEqual([
      { path: 'constructor', message: 'a required field is missing' },
    ]);
  });
});

describe('a string format in the snapshot', () => {
  it('a built-in format comes with the expression the installed zod checks it with (it differs between minors)', () => {
    const literal = (pattern: RegExp): string => JSON.stringify(`/${pattern.source}/${pattern.flags}`);
    const email = (z.email() as unknown as { _zod: { def: { pattern: RegExp } } })._zod.def.pattern;
    expect(shapeFromZod(z.email())).toEqual({
      kind: 'string',
      formats: [`email{"pattern":${literal(email)}}`],
    });
    const v4 = (z.uuidv4() as unknown as { _zod: { def: { pattern: RegExp } } })._zod.def.pattern;
    expect(shapeFromZod(z.uuidv4())).toEqual({
      kind: 'string',
      formats: [`uuid{"pattern":${literal(v4)},"version":"v4"}`],
    });
  });

  it('a custom expression and a format zod does not know: the expression is in the record', () => {
    const custom = shapeFromZod(z.email({ pattern: z.regexes.html5Email })) as {
      formats?: readonly string[];
    };
    expect(custom.formats?.[0]?.startsWith('email{"pattern":"/^[a-zA-Z0-9.!#')).toBe(true);
    expect(shapeFromZod(z.stringFormat('mine', /^a/))).toEqual({
      kind: 'string',
      formats: ['mine{"pattern":"/^a/"}'],
    });
  });
});

describe('schema depth', () => {
  it('a schema deeper than the ceiling is a contract rejection with a path, not a stack overflow', () => {
    let deep: z.ZodType = z.string();
    for (let level = 0; level < 300; level += 1) {
      deep = z.object({ n: deep });
    }
    expect(() => shapeFromZod(deep)).toThrow(ContractDefinitionError);
    expect(() => shapeFromZod(deep)).toThrow('deeper than 256');
  });
});

describe('wire values', () => {
  it('two paths into one record are a rejection, not a silently overwritten value', () => {
    expect(() => wireFromValues({ 'a.b': 'x', a: { b: 'y' } })).toThrow('a.b');
  });
});
