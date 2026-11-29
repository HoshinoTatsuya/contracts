import { z } from 'zod';

import type { Finding } from '../types/finding.type';
import type { Shape } from '../types/shape.type';
import { shapeFromZod } from '../zod/shape-from-zod';
import { compareShapes } from './compare-shapes';

/**
 * The reader is a union: choosing a variant by the tag and parsing a string set by
 * variants. The expectation is exactly the list of `code path`, not "there is at least one":
 * a false violation is as wrong as a missing one.
 */
const MODES = ['compatible', 'aligned'] as const;

const run = (writer: Shape, reader: Shape, mode: 'compatible' | 'aligned' = 'compatible') => {
  const outcome = compareShapes(writer, reader, { contract: 't', mode });
  const codes = (findings: readonly Finding[]): string[] =>
    findings.map((finding) => `${finding.code} ${finding.path}`).sort();
  return {
    violations: codes(outcome.violations),
    notes: codes(outcome.notes),
    messages: outcome.violations.map((finding) => finding.message),
  };
};
const verdict = (writer: z.ZodType, reader: z.ZodType, mode: 'compatible' | 'aligned' = 'compatible') =>
  run(shapeFromZod(writer), shapeFromZod(reader), mode);

describe('a reader union: the tag is a field that DISTINGUISHES the variants', () => {
  // The constant field `protocol` comes alphabetically before the tag `type`.
  const variantA = z.strictObject({ protocol: z.literal('p1'), type: z.literal('a'), x: z.string() });
  const variantB = z.strictObject({ protocol: z.literal('p1'), type: z.literal('b'), y: z.number() });
  const MESSAGE = z.discriminatedUnion('type', [variantA, variantB]);

  it.each(MODES)('the shape against itself: no violations and no notes (%s)', (mode) => {
    expect(verdict(MESSAGE, MESSAGE, mode)).toEqual({ violations: [], notes: [], messages: [] });
  });

  it('a constant field AFTER the tag alphabetically: no violations either', () => {
    const shape = z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('a'), zone: z.literal('z1'), x: z.string() }),
      z.strictObject({ kind: z.literal('b'), zone: z.literal('z1'), y: z.number() }),
    ]);
    expect(verdict(shape, shape, 'aligned').violations).toEqual([]);
  });

  it('a new writer variant is a violation by the tag, not by the constant field', () => {
    const next = z.discriminatedUnion('type', [
      variantA,
      variantB,
      z.strictObject({ protocol: z.literal('p1'), type: z.literal('c'), z: z.boolean() }),
    ]);
    const outcome = verdict(next, MESSAGE);
    expect(outcome.violations).toEqual(['wire-value-unknown type']);
    expect(outcome.messages).toEqual([expect.stringContaining('"c"')]);
  });

  it('a field inside a variant changed type: the path is inside THAT variant', () => {
    const next = z.discriminatedUnion('type', [
      variantA,
      z.strictObject({ protocol: z.literal('p1'), type: z.literal('b'), y: z.string() }),
    ]);
    expect(verdict(next, MESSAGE).violations).toEqual(['type-changed y']);
  });

  it('a constant field diverged on the writer: a violation by it', () => {
    const next = z.discriminatedUnion('type', [
      variantA.extend({ protocol: z.literal('p2') }),
      variantB.extend({ protocol: z.literal('p2') }),
    ]);
    expect(verdict(next, MESSAGE).violations).toEqual([
      'wire-value-unknown protocol',
      'wire-value-unknown protocol',
    ]);
  });

  it('only the COMBINATION of tags distinguishes the variants: the choice is by all tags at once', () => {
    const combined = z.union([
      z.strictObject({ proto: z.literal('p1'), type: z.literal('a'), x: z.string() }),
      z.strictObject({ proto: z.literal('p2'), type: z.literal('a'), y: z.number() }),
      z.strictObject({ proto: z.literal('p2'), type: z.literal('b'), w: z.boolean() }),
    ]);
    expect(verdict(combined, combined, 'aligned').violations).toEqual([]);
    const outcome = verdict(
      z.strictObject({ proto: z.literal('p1'), type: z.literal('b'), x: z.string() }),
      combined,
    );
    expect(outcome.violations).toEqual(['union-option-unmatched ']);
    expect(outcome.messages).toEqual([expect.stringContaining('tag combination')]);
  });

  it('there are no tags that distinguish the variants: the choice by shape comparison; none matched is a rejection with a reason', () => {
    const untagged = z.union([
      z.strictObject({ protocol: z.literal('p1'), x: z.string() }),
      z.strictObject({ protocol: z.literal('p1'), y: z.number() }),
    ]);
    expect(verdict(untagged, untagged, 'aligned').violations).toEqual([]);
    const outcome = verdict(z.strictObject({ protocol: z.literal('p1'), z: z.boolean() }), untagged);
    expect(outcome.violations).toEqual(['union-option-unmatched ']);
    expect(outcome.messages).toEqual([expect.stringContaining('do not distinguish')]);
  });

  it('a discriminated union with null on the reader: the tag still chooses the variant', () => {
    const variant = (kind: string) => z.strictObject({ kind: z.literal(kind), at: z.string() });
    const reader = z.discriminatedUnion('kind', [variant('a'), variant('b')]).nullable();
    expect(verdict(reader, reader, 'aligned').violations).toEqual([]);
    expect(verdict(variant('c'), reader).violations).toEqual(['wire-value-unknown kind']);
  });
});

describe('a writer string set against a reader union: every value by variants', () => {
  const FAILURE = z.enum(['callbacks_unsettled', 'write_failed']).nullable();

  it.each(MODES)('enum|null against enum|null: no violations and no stack overflow (%s)', (mode) => {
    expect(verdict(FAILURE, FAILURE, mode).violations).toEqual([]);
  });

  it('inside an optional variant field too', () => {
    const shape = z.object({ failure: FAILURE.optional() });
    expect(verdict(shape, shape, 'aligned').violations).toEqual([]);
  });

  it('a value the reader does not know is named, and only it', () => {
    const outcome = verdict(z.enum(['callbacks_unsettled', 'timeout', 'write_failed']).nullable(), FAILURE);
    expect(outcome.violations).toEqual(['wire-value-unknown ']);
    expect(outcome.messages).toEqual([expect.stringContaining('"timeout"')]);
    expect(outcome.messages[0]).not.toContain('"write_failed"');
  });

  it('values diverge across DIFFERENT reader variants: each one accepts its own', () => {
    const reader = z.union([z.enum(['a']), z.string().regex(/^b/), z.number()]);
    expect(verdict(z.enum(['a', 'b1']), reader).violations).toEqual([]);
    const outcome = verdict(z.enum(['a', 'b1', 'c']), reader);
    expect(outcome.violations).toEqual(['wire-value-unknown ']);
    expect(outcome.messages).toEqual([expect.stringContaining('"c"')]);
  });
});

describe('comparison depth fuse', () => {
  const nested = (depth: number): Shape => {
    let shape: Shape = { kind: 'string' };
    for (let level = 0; level < depth; level += 1) {
      shape = { kind: 'array', element: shape };
    }
    return shape;
  };

  it('an ordinary depth is compared', () => {
    expect(run(nested(100), nested(100)).violations).toEqual([]);
  });

  it('deeper than the ceiling: a clear rejection with a path, not a stack overflow', () => {
    expect(() => run(nested(300), nested(300))).toThrow(
      expect.objectContaining({
        name: 'ShapeComparisonError',
        message: expect.stringContaining('deeper than 256'),
      }),
    );
  });
});
