// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the fixture source contains template types ${…}
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONTRACT_FORMAT } from '../constants/contract-format.constant';
import type { TypeScriptProgram } from '../types/type-script-program.type';
import { createProgram } from './create-program';
import { shapeFromTypeScript } from './shape-from-type-script';
import { COMPILERS } from './testing/compilers.fixture';
import { typeScriptContract } from './type-script-contract';

/**
 * A "golden" table of edges: the path in the rejection at every recursion entry (an array
 * element, a tuple, an index signature, a key), the exact shapes of `{}`/`Object`/
 * an empty interface, the same type in neighbouring fields (the recursion detector does not
 * fire falsely), re-exports (named, `export *`, local + `export {}`)
 * and the depth ceiling as a pair "the last allowed / the first extra". The expectations
 * were written from the built package and read by eye.
 */
const nest = (depth: number, inner: string): string =>
  `${'{ a: '.repeat(depth)}${inner}${' }'.repeat(depth)}`;
const wide = Array.from({ length: 300 }, (_, index) => `f${index}: string`).join('; ');
const EDGE = [
  "export * from './other';",
  // An unresolvable module, a namespace and a rename: every kind of re-export that findDeclaration must survive.
  "export * from './missing-module';",
  "export * as nsOther from './other';",
  "export { ReA as Renamed } from './other';",
  // An import without a re-export does not make the name declared in the file.
  "import type { Third as LocalThird } from './third';",
  'export type UsesThird = { t: LocalThird };',
  // An augmentation of the global Object (in its own file): Object is still global.
  'declare global { interface Object { augmented?: string } }',
  "export { ReA, ReB, ReBoth } from './other';",
  'export { NopeExport };',
  'export default function () { return 1; }',
  'export type Esc = { t: `a.b+${string}` };',
  'export type BigTpl = { t: `id-${bigint}` };',
  'export type ArrFn = { list: Array<() => void> };',
  'export type TupFn = { t: [string, () => void] };',
  'export type IdxFn = { [k: string]: () => void };',
  'export type SymKey = { [k: symbol]: string };',
  'export type Ctor = { make: new () => object };',
  'export interface Empty {}',
  'export type HasEmpty = { e: Empty; o: Object; b: {} };',
  'export type HasNever = { n: never };',
  'export type Loose = { u: unknown; a: any };',
  'export class WithGetter { x = 1; get y(): number { return 2; } }',
  'export type GetterHolder = { g: WithGetter };',
  'export type Point = { x: number };',
  'export type TwoPoints = { a: Point; b: Point; list: Point[] };',
  'export function fnOnly(): number { return 1; }',
  'export interface Both { a: string }',
  'export const Both = 1;',
  'interface LocalThenExport { a: string }',
  'export { LocalThenExport };',
  'export interface Twice { a: string }',
  'export interface Twice { b: string }',
  `export type DepthOk = ${nest(255, 'string')};`,
  `export type DepthOver = ${nest(256, 'string')};`,
  `export type Wide = { ${wide} };`,
].join('\n');
const OTHER = [
  'export type ReA = { a: string };',
  'export type ReB = { b: number };',
  'export interface ReBoth { c: boolean }',
  'export const ReBoth = 1;',
  'export type Starred = { s: string };',
].join('\n');
const CASES: ReadonlyArray<readonly [string, unknown]> = [
  [
    'Esc',
    {
      kind: 'object',
      fields: { t: { optional: false, shape: { kind: 'template', pattern: '^a\\.b\\+[\\s\\S]{0,}$' } } },
      unknownKeys: 'strip',
    },
  ],
  ['BigTpl', 'ContractDefinitionError: BigTpl (t): part of the template type bigint is not parsed'],
  [
    'ArrFn',
    'ContractDefinitionError: ArrFn (list[]): a function in a contract: it does not exist on the wire',
  ],
  ['TupFn', 'ContractDefinitionError: TupFn (t[1]): a function in a contract: it does not exist on the wire'],
  ['IdxFn', 'ContractDefinitionError: IdxFn ({*}): a function in a contract: it does not exist on the wire'],
  ['SymKey', 'ContractDefinitionError: SymKey ({key}): type symbol has no wire shape'],
  ['Ctor', 'ContractDefinitionError: Ctor (make): a function in a contract: it does not exist on the wire'],
  [
    'HasEmpty',
    {
      kind: 'object',
      fields: {
        b: {
          optional: false,
          shape: {
            kind: 'opaque',
            reason: '{}: any value except null and undefined',
            upper: { kind: 'unknown' },
          },
        },
        e: { optional: false, shape: { kind: 'object', fields: {}, unknownKeys: 'strip' } },
        o: {
          optional: false,
          shape: {
            kind: 'opaque',
            reason: 'Object: any value except null and undefined',
            upper: { kind: 'unknown' },
          },
        },
      },
      unknownKeys: 'strip',
    },
  ],
  [
    'HasNever',
    { kind: 'object', fields: { n: { optional: false, shape: { kind: 'never' } } }, unknownKeys: 'strip' },
  ],
  [
    'Loose',
    {
      kind: 'object',
      fields: {
        a: { optional: true, shape: { kind: 'unknown' } },
        u: { optional: true, shape: { kind: 'unknown' } },
      },
      unknownKeys: 'strip',
    },
  ],
  [
    'GetterHolder',
    'ContractDefinitionError: GetterHolder (g.y): an accessor (get/set): whether it travels over JSON is up to the implementation; JSON.stringify does not carry a class getter',
  ],
  [
    'TwoPoints',
    {
      kind: 'object',
      fields: {
        a: {
          optional: false,
          shape: {
            kind: 'object',
            fields: { x: { optional: false, shape: { kind: 'number' } } },
            unknownKeys: 'strip',
          },
        },
        b: {
          optional: false,
          shape: {
            kind: 'object',
            fields: { x: { optional: false, shape: { kind: 'number' } } },
            unknownKeys: 'strip',
          },
        },
        list: {
          optional: false,
          shape: {
            kind: 'array',
            element: {
              kind: 'object',
              fields: { x: { optional: false, shape: { kind: 'number' } } },
              unknownKeys: 'strip',
            },
          },
        },
      },
      unknownKeys: 'strip',
    },
  ],
  [
    'LocalThenExport',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
  ],
  ['fnOnly', 'ContractDefinitionError: fnOnly (<dir>/edge.ts): the declaration is not found in the file'],
  [
    'Both',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
  ],
  ['Twice', 'ContractDefinitionError: Twice (<dir>/edge.ts): declared 2 times'],
  [
    'ReA',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
  ],
  [
    'Renamed',
    { kind: 'object', fields: { a: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
  ],
  ['Third', 'ContractDefinitionError: Third (<dir>/edge.ts): the declaration is not found in the file'],
  [
    'UsesThird',
    {
      kind: 'object',
      fields: {
        t: {
          optional: false,
          shape: {
            kind: 'object',
            fields: { t: { optional: false, shape: { kind: 'string' } } },
            unknownKeys: 'strip',
          },
        },
      },
      unknownKeys: 'strip',
    },
  ],
  [
    'ReB',
    { kind: 'object', fields: { b: { optional: false, shape: { kind: 'number' } } }, unknownKeys: 'strip' },
  ],
  [
    'ReBoth',
    { kind: 'object', fields: { c: { optional: false, shape: { kind: 'boolean' } } }, unknownKeys: 'strip' },
  ],
  [
    'NopeExport',
    'ContractDefinitionError: NopeExport (<dir>/edge.ts): the declaration is not found in the file',
  ],
  [
    'Starred',
    { kind: 'object', fields: { s: { optional: false, shape: { kind: 'string' } } }, unknownKeys: 'strip' },
  ],
];
const dir = mkdtempSync(join(tmpdir(), 'contracts-shape-edges-'));
beforeAll(() => {
  writeFileSync(join(dir, 'edge.ts'), EDGE);
  writeFileSync(join(dir, 'other.ts'), OTHER);
  writeFileSync(join(dir, 'third.ts'), 'export type Third = { t: string };');
  writeFileSync(join(dir, 'lonely.ts'), 'export type Lonely = { a: string };');
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
const outcome = (run: () => unknown): unknown => {
  try {
    return run();
  } catch (error) {
    return error instanceof Error
      ? `${error.name}: ${error.message.split(dir).join('<dir>')}`
      : String(error);
  }
};

// One table for all compilers: the parsing edges must match in 5.9, 6.0 and 7.x.
describe.each(COMPILERS)('%s (%s)', (compiler) => {
  // One program per table of the edge.ts file: building a TypeScript program is the most expensive part of a case.
  let program: TypeScriptProgram;
  beforeAll(() => {
    program = createProgram([join(dir, 'edge.ts')], { compiler });
  });
  afterAll(() => {
    program.dispose();
  });
  const shape = (type: string, file = 'edge.ts', tsconfig?: string): unknown =>
    outcome(() =>
      shapeFromTypeScript({
        file: join(dir, file),
        type,
        compiler,
        ...(tsconfig === undefined ? {} : { tsconfig: join(dir, tsconfig) }),
        ...(file === 'edge.ts' && tsconfig === undefined ? { program } : {}),
      }),
    );

  describe('shapeFromTypeScript: parsing edges', () => {
    it.each(CASES)('%s', (name, expected) => {
      expect(shape(name)).toEqual(expected);
    });

    it('depth ceiling: the last allowed level passes, the next one is a rejection with a path', () => {
      const ok = shape('DepthOk') as { kind: string };
      expect(ok.kind).toBe('object');
      expect(shape('DepthOver')).toBe(
        `ContractDefinitionError: DepthOver (${Array.from({ length: 256 }, () => 'a').join('.')}): type deeper than ${CONTRACT_FORMAT.MAX_SHAPE_DEPTH} levels (an endlessly expanding generic?)`,
      );
    });

    it('depth is counted along the path, not by the number of neighbouring fields', () => {
      const wideShape = shape('Wide') as { fields: Record<string, unknown> };
      expect(Object.keys(wideShape.fields)).toHaveLength(300);
    });

    it('the file is not in the passed program: a rejection with a reason, not a TypeError', () => {
      expect(
        outcome(() => shapeFromTypeScript({ file: join(dir, 'lonely.ts'), type: 'Lonely', program })),
      ).toBe('ContractDefinitionError: Lonely (<dir>/lonely.ts): file not found by the TypeScript program');
    });
  });

  describe('shapeFromTypeScript: project tsconfig', () => {
    beforeAll(() => {
      writeFileSync(join(dir, 'opt.ts'), 'export type Opt = { a?: string; t: [string, number?] };');
      writeFileSync(
        join(dir, 'exact.json'),
        JSON.stringify({ compilerOptions: { exactOptionalPropertyTypes: true } }),
      );
      writeFileSync(join(dir, 'bad.json'), '{ "compilerOptions": ');
      mkdirSync(join(dir, 'esm'), { recursive: true });
      writeFileSync(join(dir, 'esm', 'package.json'), JSON.stringify({ type: 'module' }));
      writeFileSync(join(dir, 'esm', 'dto.ts'), 'export type Dto = { id: string };');
      writeFileSync(
        join(dir, 'esm', 'main.ts'),
        "import type { Dto } from './dto';\nexport type Wrapped = { d: Dto };",
      );
      writeFileSync(
        join(dir, 'esm', 'tsconfig.json'),
        JSON.stringify({ compilerOptions: { module: 'esnext', moduleResolution: 'bundler' } }),
      );
    });

    it('exactOptionalPropertyTypes: an optional field and a tuple element stay optional', () => {
      const expected = {
        kind: 'object',
        fields: {
          a: { optional: true, shape: { kind: 'string' } },
          t: {
            optional: false,
            shape: {
              kind: 'tuple',
              items: [
                { kind: 'string' },
                { kind: 'union', options: [{ kind: 'number' }, { kind: 'undefined' }] },
              ],
            },
          },
        },
        unknownKeys: 'strip',
      };
      expect(shape('Opt', 'opt.ts', 'exact.json')).toEqual(expected);
      expect(shape('Opt', 'opt.ts')).toEqual(expected);
    });

    it('moduleResolution from tsconfig: an import without an extension resolves; without tsconfig a rejection, not "anything"', () => {
      expect(shape('Wrapped', 'esm/main.ts', 'esm/tsconfig.json')).toEqual({
        kind: 'object',
        fields: {
          d: {
            optional: false,
            shape: {
              kind: 'object',
              fields: { id: { optional: false, shape: { kind: 'string' } } },
              unknownKeys: 'strip',
            },
          },
        },
        unknownKeys: 'strip',
      });
      expect(shape('Wrapped', 'esm/main.ts')).toBe(
        'ContractDefinitionError: Wrapped (d): the type is not resolved by the compiler (module or name not found): the shape is unknown',
      );
    });

    it('allowJs from tsconfig: a type from a JS module expands; without tsconfig a rejection, not "anything"', () => {
      mkdirSync(join(dir, 'js'), { recursive: true });
      writeFileSync(join(dir, 'js', 'package.json'), JSON.stringify({ type: 'module' }));
      writeFileSync(join(dir, 'js', 'dto.js'), 'export function make() { return { id: "x" }; }\n');
      writeFileSync(
        join(dir, 'js', 'main.ts'),
        "import { make } from './dto.js';\nexport type Wrapped = { d: ReturnType<typeof make> };",
      );
      writeFileSync(join(dir, 'js', 'tsconfig.json'), JSON.stringify({ compilerOptions: { allowJs: true } }));
      expect(shape('Wrapped', 'js/main.ts', 'js/tsconfig.json')).toEqual({
        kind: 'object',
        fields: {
          d: {
            optional: false,
            shape: {
              kind: 'object',
              fields: { id: { optional: false, shape: { kind: 'string' } } },
              unknownKeys: 'strip',
            },
          },
        },
        unknownKeys: 'strip',
      });
      expect(shape('Wrapped', 'js/main.ts')).toBe(
        'ContractDefinitionError: Wrapped (d): the type is not resolved by the compiler (module or name not found): the shape is unknown',
      );
    });

    it('target from tsconfig sets the type library: WeakRef under ES2020 is not resolved, by default (ES2022) it is an object with a method', () => {
      writeFileSync(join(dir, 'weak.ts'), 'export type WithRef = { r: WeakRef<object> };');
      writeFileSync(join(dir, 'es2020.json'), JSON.stringify({ compilerOptions: { target: 'ES2020' } }));
      expect(shape('WithRef', 'weak.ts', 'es2020.json')).toBe(
        'ContractDefinitionError: WithRef (r): the type is not resolved by the compiler (module or name not found): the shape is unknown',
      );
      expect(shape('WithRef', 'weak.ts')).toBe(
        'ContractDefinitionError: WithRef (r.deref): a method in a contract: it does not exist on the wire',
      );
    });

    // A difference of compilers, not of the adapter: in 6.0 target ES5 is deprecated, in 7.x it does not exist: the library is at least ES2015.
    it('target ES5: in 5.9 Set is not resolved, in 6.0 and 7.x the library is ES2015+, Set is an object with methods', () => {
      writeFileSync(join(dir, 'set.ts'), 'export type WithSet = { s: Set<string> };');
      writeFileSync(join(dir, 'es5.json'), JSON.stringify({ compilerOptions: { target: 'ES5' } }));
      expect(shape('WithSet', 'set.ts', 'es5.json')).toBe(
        compiler === 'typescript'
          ? 'ContractDefinitionError: WithSet (s): the type is not resolved by the compiler (module or name not found): the shape is unknown'
          : 'ContractDefinitionError: WithSet (s.add): a method in a contract: it does not exist on the wire',
      );
    });

    it('tsconfig cannot be read: a rejection with the path and the compiler reason', () => {
      expect(shape('Opt', 'opt.ts', 'bad.json')).toBe(
        'ContractDefinitionError: tsconfig (<dir>/bad.json): Expression expected.',
      );
    });

    it('typeScriptContract: version not parsed is a rejection before type parsing', () => {
      expect(
        outcome(() =>
          typeScriptContract({
            name: 'task',
            version: 'v1',
            file: join(dir, 'opt.ts'),
            type: 'Opt',
            compiler,
          }),
        ),
      ).toBe('ContractDefinitionError: task: version is not parsed: "v1"');
    });
  });
});
