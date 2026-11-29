// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the fixture source contains template strings ${…}
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * The built package in a consumer project where the `typescript` package is exactly one
 * version, as at a consumer (5.9, 6.0, 7.0, 7.1 beta), without choosing the engine
 * by hand: the engine is chosen by the API of the installed `typescript`. The code runs in
 * real Node (a child process), not in the jest module registry: the TS 7 API is
 * ESM, and the jest registry does not load it, while a consumer calls the package both from jest and
 * from the CLI. The result on the same sources must match between versions.
 *
 * The built `dist` is required (`pnpm test` builds it first).
 */
const ROOT = join(__dirname, '..', '..');
const COMPILERS: ReadonlyArray<readonly [string, string]> = [
  ['typescript', '5.9'],
  ['typescript-6', '6.0'],
  ['typescript-7', '7.0'],
  ['typescript-7-1', '7.1'],
];
const SOURCES: Readonly<Record<string, string>> = {
  'src/proto.ts': "export type Proto = 'http' | 'https';\nexport const PREFIX = 'svc';\n",
  'src/dto.ts': [
    // Data, not prose: a comment in Greek letters (U+0370 block; it reads "Greek before the declarations:
    // positions and strings are in UTF-16 units"), so that two-byte UTF-8 characters precede the
    // declarations and byte offsets diverge from UTF-16 offsets.
    '// \u0395\u03bb\u03bb\u03b7\u03bd\u03b9\u03ba\u03ac \u03c0\u03c1\u03b9\u03bd \u03b1\u03c0\u03cc \u03c4\u03b9\u03c2 \u03b4\u03b7\u03bb\u03ce\u03c3\u03b5\u03b9\u03c2: \u03b8\u03ad\u03c3\u03b5\u03b9\u03c2 \u03ba\u03b1\u03b9 \u03c3\u03c5\u03bc\u03b2\u03bf\u03bb\u03bf\u03c3\u03b5\u03b9\u03c1\u03ad\u03c2 \u2014 \u03c3\u03b5 \u03bc\u03bf\u03bd\u03ac\u03b4\u03b5\u03c2 UTF-16',
    "import type { Proto } from './proto';",
    "export enum Kind { Scan = 'scan', Probe = 'probe' }",
    'interface Base { taskId: string }',
    'export interface Dto extends Base {',
    '  proto: Proto;',
    '  port?: number;',
    '  hosts: readonly { name: string; weight: number | null }[];',
    '  kind: Kind;',
    '  pair: [string, number?];',
    '  key: `lock:${string}`;',
    '  at: Date;',
    '  extra: Record<string, boolean>;',
    "  id: string & { __brand: 'Id' };",
    '  trace: string | undefined;',
    '}',
    'export type WithFn = { run: () => void };',
    '',
  ].join('\n'),
  'src/wire.ts': [
    "import { PREFIX } from './proto';",
    "import { Kind } from './dto';",
    'export const QUEUES = {',
    '  scan: `${PREFIX}:scan-tasks`,',
    '  ttl: 20 * 60_000,',
    '  kind: Kind.Probe,',
    '  lock: (id: string) => `${PREFIX}:lock:${id}`,',
    '} as const;',
    'export const BAD = { v: Math.max(1, 2) };',
    '// import with a re-export: the declaration is in dto.ts',
    'export { Kind };',
    '',
  ].join('\n'),
  'src/use.ts': [
    "import { QUEUES } from './wire';",
    '// the key "svc:scan-tasks" in a comment is not a hit',
    "const queue = 'svc:scan-tasks';",
    'export const same = queue === QUEUES.scan;',
    '',
  ].join('\n'),
};
/** The same program for the consumer: shape, values, snapshot, rejection, literal search. */
const SCRIPT = `
const { join } = require('node:path');
const t = require('@hoshinotatsuya/contracts/typescript');
const src = join(process.cwd(), 'src');
const out = {};
const run = (name, fn) => {
  try { out[name] = fn(); } catch (error) { out[name] = error.name + ': ' + error.message.split(src).join('<src>'); }
};
run('compiler', () => {
  const program = t.createProgram([join(src, 'dto.ts')]);
  program.dispose();
  return { api: program.compiler.api, version: program.compiler.version.split('.').slice(0, 2).join('.') };
});
run('shape', () => t.shapeFromTypeScript({ file: join(src, 'dto.ts'), type: 'Dto' }));
run('refusal', () => t.shapeFromTypeScript({ file: join(src, 'dto.ts'), type: 'WithFn' }));
run('wire', () => t.wireFromTypeScript({ file: join(src, 'wire.ts'), names: ['QUEUES', 'Kind'] }));
run('wireRefusal', () => t.wireFromTypeScript({ file: join(src, 'wire.ts'), names: ['BAD'] }));
run('snapshot', () =>
  t.typeScriptContract({
    name: 'scan', version: '1.2.0', file: join(src, 'dto.ts'), type: 'Dto',
    wire: { file: join(src, 'wire.ts'), names: ['QUEUES'] },
  }).snapshot('writer'));
run('literals', () => t.findWireLiterals({ root: src, values: ['svc:scan-tasks'], declaredIn: ['wire.ts'] }));
process.stdout.write(JSON.stringify(out));
`;
const OBJECT = (fields: Record<string, unknown>): unknown => ({
  kind: 'object',
  fields,
  unknownKeys: 'strip',
});
const FIELD = (shape: unknown, optional = false): unknown => ({ optional, shape });
const SHAPE = OBJECT({
  at: FIELD({ kind: 'date' }),
  extra: FIELD({ kind: 'record', key: { kind: 'string' }, value: { kind: 'boolean' } }),
  hosts: FIELD({
    kind: 'array',
    element: OBJECT({
      name: FIELD({ kind: 'string' }),
      weight: FIELD({ kind: 'union', options: [{ kind: 'null' }, { kind: 'number' }] }),
    }),
  }),
  id: FIELD({ kind: 'string' }),
  key: FIELD({ kind: 'template', pattern: '^lock:[\\s\\S]{0,}$' }),
  kind: FIELD({ kind: 'enum', values: ['probe', 'scan'] }),
  pair: FIELD({
    kind: 'tuple',
    items: [{ kind: 'string' }, { kind: 'union', options: [{ kind: 'number' }, { kind: 'undefined' }] }],
  }),
  port: FIELD({ kind: 'number' }, true),
  proto: FIELD({ kind: 'enum', values: ['http', 'https'] }),
  taskId: FIELD({ kind: 'string' }),
  trace: FIELD({ kind: 'string' }, true),
});
const WIRE = {
  'QUEUES.scan': { type: 'string', value: 'svc:scan-tasks' },
  'QUEUES.ttl': { type: 'number', value: 1_200_000 },
  'QUEUES.kind': { type: 'string', value: 'probe' },
  'QUEUES.lock': { type: 'template', arity: 1, value: 'svc:lock:${0}' },
  'Kind.Scan': { type: 'string', value: 'scan' },
  'Kind.Probe': { type: 'string', value: 'probe' },
};
const EXPECTED = {
  shape: SHAPE,
  refusal: 'ContractDefinitionError: WithFn (run): a function in a contract: it does not exist on the wire',
  wire: WIRE,
  wireRefusal: 'ContractDefinitionError: wire (BAD.v): the value form is not parsed: Math.max(1, 2)',
  snapshot: {
    role: 'writer',
    version: '1.2.0',
    versionField: null,
    legacyVersion: null,
    extraFields: 'unchecked',
    shape: SHAPE,
    wire: {
      'QUEUES.scan': WIRE['QUEUES.scan'],
      'QUEUES.ttl': WIRE['QUEUES.ttl'],
      'QUEUES.kind': WIRE['QUEUES.kind'],
      'QUEUES.lock': WIRE['QUEUES.lock'],
    },
    examples: [],
  },
  literals: { files: 3, hits: [{ file: 'use.ts', line: 3, value: 'svc:scan-tasks' }] },
};

const work = mkdtempSync(join(tmpdir(), 'contracts-installed-compiler-'));
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

/** A consumer project: the built package as a copy (its `require('typescript')` resolves from the project) and `typescript` of choice. */
const project = (name: string, typescript: (modules: string) => void): string => {
  const dir = join(work, name);
  const modules = join(dir, 'node_modules');
  const pkg = join(modules, '@hoshinotatsuya', 'contracts');
  mkdirSync(pkg, { recursive: true });
  cpSync(join(ROOT, 'package.json'), join(pkg, 'package.json'));
  cpSync(join(ROOT, 'dist'), join(pkg, 'dist'), { recursive: true });
  for (const [file, text] of Object.entries(SOURCES)) {
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  typescript(modules);
  return dir;
};
const runIn = (dir: string, script: string): { status: number | null; stdout: string; stderr: string } => {
  // NODE_PATH is set by the pnpm wrappers (`node_modules/.bin/*`): with it the project would see the package typescript, not its own.
  const { NODE_PATH: _inherited, ...env } = process.env;
  const child = spawnSync(process.execPath, ['-e', script], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env,
  });
  // A process killed by a signal (timeout) is not "empty output": the reason is visible in the comparison stderr.
  const killed = child.signal === null ? '' : `[killed by signal ${child.signal}]`;
  return { status: child.status, stdout: child.stdout, stderr: `${child.stderr}${killed}` };
};

describe('the built package at a consumer: the engine by the installed typescript', () => {
  beforeAll(() => {
    if (!existsSync(join(ROOT, 'dist', 'typescript', 'index.js'))) {
      throw new Error('no built dist: pnpm run build');
    }
  });

  it.each(COMPILERS)(
    '%s (%s): shape, values, snapshot, rejections and literals as in the reference',
    (alias, version) => {
      const dir = project(alias, (modules) => {
        symlinkSync(realpathSync(join(ROOT, 'node_modules', alias)), join(modules, 'typescript'), 'dir');
      });
      const child = runIn(dir, SCRIPT);
      // The TypeScript 7 API spawns its compiler with stderr inherited and stops it with a kill on close();
      // the compiler sometimes prints exactly "context canceled" while shutting down (seen on Linux CI). That
      // line is the compiler's, not ours, and only that exact line is tolerated, only on TypeScript 7.
      const stderr = version.startsWith('7.')
        ? child.stderr
            .split('\n')
            .filter((line) => line !== 'context canceled')
            .join('\n')
            .trim()
        : child.stderr;
      expect({ status: child.status, stderr }).toEqual({ status: 0, stderr: '' });
      expect(JSON.parse(child.stdout)).toEqual({
        ...EXPECTED,
        compiler: { api: version.startsWith('7.') ? 'native' : 'classic', version },
      });
    },
  );

  it('typescript is not installed: the subpath loads, the call is a rejection with a reason, not "Cannot find module" at import', () => {
    const dir = project('absent', () => undefined);
    const child = runIn(
      dir,
      `const t = require('@hoshinotatsuya/contracts/typescript');
       try { const program = t.createProgram(['src/dto.ts']); process.stdout.write('built: ' + JSON.stringify(program.compiler)); program.dispose(); } catch (error) { process.stdout.write(error.name + ': ' + error.message); }`,
    );
    expect(child).toEqual({
      status: 0,
      stderr: '',
      stdout: expect.stringMatching(/^TypeScriptCompilerError: package typescript is not found/),
    });
  });

  /** A future `typescript` version with an unfamiliar API shape (this is how a 7.x that moved the API again would look). */
  const futureTypeScript = (modules: string): void => {
    mkdirSync(join(modules, 'typescript'));
    writeFileSync(
      join(modules, 'typescript', 'package.json'),
      JSON.stringify({ name: 'typescript', version: '8.0.0', main: 'index.js' }),
    );
    writeFileSync(join(modules, 'typescript', 'index.js'), "exports.version = '8.0.0';\n");
  };

  it('an unfamiliar typescript shape and no fallback: a rejection with the version, what is missing and a hint, not a TypeError', () => {
    const dir = project('unknown', futureTypeScript);
    const child = runIn(
      dir,
      `const t = require('@hoshinotatsuya/contracts/typescript');
       try { const program = t.createProgram(['src/dto.ts']); process.stdout.write('built: ' + JSON.stringify(program.compiler)); program.dispose(); } catch (error) { process.stdout.write(error.name + ': ' + error.message); }`,
    );
    expect(child).toEqual({
      status: 0,
      stderr: '',
      stdout: expect.stringMatching(
        /^TypeScriptCompilerError: typescript 8\.0\.0 .*: the API shape is not recognized: .*; the fallback @typescript\/typescript6 does not fit either: package @typescript\/typescript6 is not found .*or @typescript\/typescript6 is required$/,
      ),
    });
  });

  it('an unfamiliar typescript shape, @typescript/typescript6 installed: the snapshot with the former JS API as in the reference', () => {
    const dir = project('fallback', (modules) => {
      futureTypeScript(modules);
      mkdirSync(join(modules, '@typescript'));
      symlinkSync(
        realpathSync(join(ROOT, 'node_modules', '@typescript', 'typescript6')),
        join(modules, '@typescript', 'typescript6'),
        'dir',
      );
    });
    const child = runIn(dir, SCRIPT);
    expect({ status: child.status, stderr: child.stderr }).toEqual({ status: 0, stderr: '' });
    expect(JSON.parse(child.stdout)).toEqual({ ...EXPECTED, compiler: { api: 'classic', version: '6.0' } });
  });
});
