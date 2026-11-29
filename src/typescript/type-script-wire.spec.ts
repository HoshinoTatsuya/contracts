// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the fixture source contains template types ${…}
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import ts from 'typescript';

import { regexOf } from '../shape/regex-of';
import type { Shape } from '../types/shape.type';
import type { TypeScriptProgram } from '../types/type-script-program.type';
import { createProgram } from './create-program';
import { shapeFromTypeScript } from './shape-from-type-script';
import { COMPILERS } from './testing/compilers.fixture';

/**
 * TypeScript types for which the snapshot diverged from what actually travels over JSON
 * or what `tsc` lets through:
 *
 * - an optional tuple member (`[string, number?]`) may be absent;
 * - a member AFTER the rest (`[string, ...number[], boolean]`): the positions are not
 *   fixed, the tuple shape cannot express it;
 * - a symbol key (`[Symbol.iterator]`) is not a wire field, and the number in the name
 *   (`__@iterator@37`) made the snapshot non-deterministic;
 * - `${number}` in a template is what `tsc` accepts (`1e5`, `.5`, `0x1F`);
 * - an index signature value `T | undefined`: JSON drops the property.
 */
const root = mkdtempSync(join(tmpdir(), 'contracts-ts-wire-'));
const file = join(root, 'types.ts');
writeFileSync(
  file,
  [
    'export type Optional = { t: [string, number?] };',
    'export type Middle = { t: [string, ...number[], boolean] };',
    'export interface WithIterator { a: number; [Symbol.iterator](): Iterator<number> }',
    'export type Iterated = { w: { a: number; [Symbol.iterator]: () => Iterator<number> } };',
    'export type Tpl = { id: `id-${number}` };',
    'export type Dict = { d: Record<string, string | undefined> };',
    'export const accepted: Tpl[] = [{ id: "id-1e5" }, { id: "id-.5" }, { id: "id-0x1F" }, { id: "id- 7" }, { id: "id-1" }];',
  ].join('\n'),
);
const field = (shape: Shape, name: string): Shape =>
  shape.kind === 'object' ? (shape.fields[name]?.shape as Shape) : shape;

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

// One table for all compilers.
describe.each(COMPILERS)(
  'TypeScript: tuples, symbols, template ${number}, a record with undefined: %s (%s)',
  (compiler) => {
    let program: TypeScriptProgram;
    beforeAll(() => {
      program = createProgram([file], { compiler });
    });
    afterAll(() => {
      program.dispose();
    });
    const shapeOf = (type: string): Shape => shapeFromTypeScript({ file, type, program });

    it('an optional tuple member is a union with undefined', () => {
      expect(field(shapeOf('Optional'), 't')).toEqual({
        kind: 'tuple',
        items: [{ kind: 'string' }, { kind: 'union', options: [{ kind: 'number' }, { kind: 'undefined' }] }],
      });
    });

    it('an optional tuple member with exactOptionalPropertyTypes may also be absent', () => {
      const tsconfig = join(root, 'tsconfig.exact.json');
      writeFileSync(
        tsconfig,
        JSON.stringify({ compilerOptions: { strict: true, exactOptionalPropertyTypes: true } }),
      );
      const exact = createProgram([file], { tsconfig, compiler });
      try {
        expect(field(shapeFromTypeScript({ file, type: 'Optional', program: exact }), 't')).toEqual({
          kind: 'tuple',
          items: [
            { kind: 'string' },
            { kind: 'union', options: [{ kind: 'number' }, { kind: 'undefined' }] },
          ],
        });
      } finally {
        exact.dispose();
      }
    });

    it('a member after the rest is opaque with the bound "an array of any member", not a wrong order', () => {
      expect(field(shapeOf('Middle'), 't')).toEqual({
        kind: 'opaque',
        reason: 'a tuple with members after the rest: member positions are not fixed',
        upper: {
          kind: 'array',
          element: { kind: 'union', options: [{ kind: 'boolean' }, { kind: 'number' }, { kind: 'string' }] },
          minItems: 2,
        },
      });
    });

    it('a symbol key does not get into the snapshot', () => {
      expect(shapeOf('WithIterator')).toEqual({
        kind: 'object',
        fields: { a: { optional: false, shape: { kind: 'number' } } },
        unknownKeys: 'strip',
      });
      expect(field(shapeOf('Iterated'), 'w')).toEqual({
        kind: 'object',
        fields: { a: { optional: false, shape: { kind: 'number' } } },
        unknownKeys: 'strip',
      });
    });

    it('${number} accepts what tsc lets through and does not accept an empty string or a non-number', () => {
      const template = field(shapeOf('Tpl'), 'id');
      expect(template.kind).toBe('template');
      const pattern = new RegExp((template as { pattern: string }).pattern);
      // These strings were accepted by the compiler in the fixture above (a program without errors).
      expect(['id-1e5', 'id-.5', 'id-0x1F', 'id- 7', 'id-1'].map((value) => pattern.test(value))).toEqual([
        true,
        true,
        true,
        true,
        true,
      ]);
      expect(['id-', 'id-x', 'id-1x', 'id-0x'].map((value) => pattern.test(value))).toEqual([
        false,
        false,
        false,
        false,
      ]);
      expect(regexOf(`/${(template as { pattern: string }).pattern}/`)).not.toBeNull();
    });

    it('a record value without undefined: JSON drops it', () => {
      expect(field(shapeOf('Dict'), 'd')).toEqual({
        kind: 'record',
        key: { kind: 'string' },
        value: { kind: 'string' },
      });
    });

    it('control: the fixture compiles without errors (TypeScript 5.9)', () => {
      const control = ts.createProgram([file], {
        strict: true,
        noEmit: true,
        target: ts.ScriptTarget.ES2022,
      });
      const errors = control
        .getSemanticDiagnostics(control.getSourceFile(file))
        .map((diagnostic) => String(diagnostic.messageText));
      expect(errors).toEqual([]);
    });
  },
);
