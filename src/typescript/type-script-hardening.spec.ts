import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ContractDefinitionError } from '../errors/contract-definition.error';
import { shapeFromTypeScript } from './shape-from-type-script';
import { COMPILERS } from './testing/compilers.fixture';

/**
 * Types whose wire shape does not match the declared one: a class getter
 * (JSON does not carry it), `object` (an array is an object too), `{}` (a primitive too),
 * an endlessly expanding generic.
 */
const dir = mkdtempSync(join(tmpdir(), 'contracts-ts-hardening-'));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
const file = join(dir, 'types.ts');
writeFileSync(
  file,
  `
export class WithGetter { x = 1; get y(): number { return 2; } }
export type GetterHolder = { g: WithGetter };
export type Obj = { o: object };
export type Anything = { v: {} };
export type Deep<T> = { next: Deep<[T]> };
export type DeepS = Deep<string>;
export type Loose = { u: unknown; a: any };
`,
);
describe.each(COMPILERS)('TypeScript: the wire shape, not the declared one: %s (%s)', (compiler) => {
  const shape = (type: string) => shapeFromTypeScript({ compiler, file, type });

  it('a class getter is a rejection: JSON.stringify of an instance does not carry it', () => {
    expect(() => shape('GetterHolder')).toThrow(ContractDefinitionError);
    expect(() => shape('GetterHolder')).toThrow('g.y');
  });

  it('object is an object or an array with anything, not an empty strip object', () => {
    expect(shape('Obj')).toEqual({
      kind: 'object',
      unknownKeys: 'strip',
      fields: {
        o: {
          optional: false,
          shape: {
            kind: 'union',
            options: [
              { kind: 'array', element: { kind: 'unknown' } },
              { kind: 'object', fields: {}, unknownKeys: 'keep', rest: { kind: 'unknown' } },
            ],
          },
        },
      },
    });
  });

  it('{} is any value except null and undefined: the shape does not express it', () => {
    const outer = shape('Anything') as unknown as { fields: { v: { shape: { kind: string } } } };
    expect(outer.fields.v.shape.kind).toBe('opaque');
  });

  it('an endlessly expanding generic is a contract rejection, not a RangeError', () => {
    expect(() => shape('DeepS')).toThrow(ContractDefinitionError);
  });

  it('unknown and any: the writer may put undefined; over JSON the field disappears', () => {
    const outer = shape('Loose') as unknown as { fields: Record<string, { optional: boolean }> };
    expect([outer.fields.u?.optional, outer.fields.a?.optional]).toEqual([true, true]);
  });
});
