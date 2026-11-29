import { dirname, join } from 'node:path';

import { TypeScriptCompilerError } from '../../errors/type-script-compiler.error';
import { COMPILERS } from '../testing/compilers.fixture';
import { loadTypeScript } from './load-type-script';
import { nativeRequire } from './native-require';
import { selectEngine } from './select-engine';

/**
 * The engine is chosen by the actual API of the installed package, and the API shape
 * is checked against the list of everything parsing uses. The TS 7 API is marked
 * unstable (7.1 already moved the entries and changed how a project is opened): if
 * the shape changes again, the rejection must name WHAT is missing and in which version, and
 * not fail with a `TypeError` in the middle of parsing. The fakes are built from the real
 * modules of the installed versions with one member removed, so every item of the
 * list is checked for "notices the loss".
 */
const load = nativeRequire(join(process.cwd(), 'package.json'));
const installed = (name: string): { version: string; directory: string } => {
  const manifest = load.resolve(`${name}/package.json`);
  return { version: (load(manifest) as { version: string }).version, directory: dirname(manifest) };
};
const refusal = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return error instanceof TypeScriptCompilerError
      ? `${error.name}: ${error.message}`
      : `FOREIGN REJECTION: ${String(error)}`;
  }
  return 'NO REJECTION';
};
/** A module with replaced members (undefined means the member is removed), the rest is real. */
const patched = (module: unknown, changes: Readonly<Record<string, unknown>>): unknown => {
  const copy: Record<string, unknown> = { ...(module as Record<string, unknown>) };
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) {
      delete copy[key];
    } else {
      copy[key] = value;
    }
  }
  return copy;
};
/** A class prototype without one member: in TS 7 type checker methods are prototype members (in 7.1, getters). */
const withoutMember = (owner: unknown, member: string): unknown => {
  const prototype = (owner as { prototype: object }).prototype;
  const names = new Set<string>();
  for (
    let level: object | null = prototype;
    level !== null && level !== Object.prototype;
    level = Object.getPrototypeOf(level)
  ) {
    for (const name of Object.getOwnPropertyNames(level)) {
      names.add(name);
    }
  }
  names.delete(member);
  const fake = function Fake(): void {} as unknown as { prototype: object };
  fake.prototype = Object.fromEntries([...names].map((name) => [name, true]));
  return fake;
};

describe('engine choice by the API of the installed typescript', () => {
  it.each(COMPILERS)('%s (%s): the engine by the API shape and the package version', (compiler, version) => {
    const engine = loadTypeScript(compiler);
    expect({
      api: engine.compiler.api,
      version: engine.compiler.version.split('.').slice(0, 2).join('.'),
    }).toEqual({
      api: version.startsWith('7.') ? 'native' : 'classic',
      version,
    });
    expect(engine.compiler.directory).toBe(installed(compiler).directory);
  });

  it('7.0 has the unstable/* layout, 7.1 root entries: each version finds its own', () => {
    const seen: Record<string, string[]> = { 'typescript-7': [], 'typescript-7-1': [] };
    for (const name of Object.keys(seen)) {
      selectEngine(
        name,
        (id) => {
          seen[name]?.push(id);
          return load(id);
        },
        installed(name),
      );
    }
    expect(seen).toEqual({
      'typescript-7': [
        'typescript-7',
        'typescript-7/sync',
        'typescript-7/unstable/sync',
        'typescript-7/unstable/ast',
        'typescript-7/unstable/ast/is',
      ],
      'typescript-7-1': [
        'typescript-7-1',
        'typescript-7-1/sync',
        'typescript-7-1/ast',
        'typescript-7-1/ast/is',
        'typescript-7-1/fs',
      ],
    });
  });

  describe.each([
    ['typescript-7', '/unstable'],
    ['typescript-7-1', ''],
  ])('%s: a removed API member is a rejection with its name', (name, prefix) => {
    const real = (path: string): unknown => load(`${name}${prefix}/${path}`);
    const select = (replace: Readonly<Record<string, unknown>>): string =>
      refusal(() => selectEngine(name, (id) => (id in replace ? replace[id] : load(id)), installed(name)));
    const sync = `${name}${prefix}/sync`;

    it('a type checker method', () => {
      expect(
        select({
          [sync]: patched(real('sync'), {
            Checker: withoutMember((real('sync') as { Checker: unknown }).Checker, 'getTypeAtLocation'),
          }),
        }),
      ).toMatch(/: the API shape is not recognized: missing Checker\.getTypeAtLocation$/);
    });

    it('the way to open a project', () => {
      const open = prefix === '' ? 'createSnapshot' : 'updateSnapshot';
      expect(
        select({
          [sync]: patched(real('sync'), { API: withoutMember((real('sync') as { API: unknown }).API, open) }),
        }),
      ).toMatch(new RegExp(`: the API shape is not recognized: missing API\\.${open}$`));
    });

    it('a type flag and the compiler error marker', () => {
      const flags = { ...(real('sync') as { TypeFlags: Record<string, number> }).TypeFlags };
      delete flags.TemplateLiteral;
      expect(select({ [sync]: patched(real('sync'), { TypeFlags: flags, isErrorType: undefined }) })).toMatch(
        new RegExp(
          `: the API shape is not recognized: missing ${sync}\\.isErrorType, TypeFlags\\.TemplateLiteral$`,
        ),
      );
    });

    it('a node kind check and a node kind', () => {
      const ast = real('ast') as { SyntaxKind: Record<string, number> };
      const kinds = { ...ast.SyntaxKind };
      delete kinds.AsteriskAsteriskToken;
      expect(
        select({
          [`${name}${prefix}/ast/is`]: patched(real('ast/is'), { isTypeAssertion: undefined }),
          [`${name}${prefix}/ast`]: patched(ast, { SyntaxKind: kinds }),
        }),
      ).toMatch(
        new RegExp(
          `: the API shape is not recognized: missing SyntaxKind\\.AsteriskAsteriskToken, ${name}${prefix}/ast/is\\.isTypeAssertion$`,
        ),
      );
    });
  });

  it('7.1: without the file system layer: a rejection with the entry name', () => {
    expect(
      refusal(() =>
        selectEngine(
          'typescript-7-1',
          (id) => (id === 'typescript-7-1/fs' ? {} : load(id)),
          installed('typescript-7-1'),
        ),
      ),
    ).toMatch(/: the API shape is not recognized: missing typescript-7-1\/fs\.createFileSystemLayer$/);
  });

  it('5.9: a JS API without a node kind check or a flag: a rejection with the name', () => {
    const ts = load('typescript') as Record<string, unknown>;
    expect(
      refusal(() =>
        selectEngine(
          'typescript',
          () => patched(ts, { isSatisfiesExpression: undefined, ElementFlags: { Optional: 2 } }),
          installed('typescript'),
        ),
      ),
    ).toMatch(
      /^TypeScriptCompilerError: typescript 5\.9\.\d+ \(.+\): the API shape is not recognized: missing typescript\.isSatisfiesExpression, ElementFlags\.Variable$/,
    );
  });

  it('neither a JS API nor a known TS 7 layout: a rejection with the list of what was looked for', () => {
    const missing = Object.assign(new Error('no entry'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' });
    expect(
      refusal(() =>
        selectEngine(
          'typescript',
          (id) => {
            if (id === 'typescript') {
              return { version: '8.0.0' };
            }
            throw missing;
          },
          { version: '8.0.0', directory: '/pkg' },
        ),
      ),
    ).toBe(
      'TypeScriptCompilerError: typescript 8.0.0 (/pkg): the API shape is not recognized: missing createProgram (TypeScript 5.9/6.x), typescript/sync (TypeScript 7), typescript/unstable/sync (TypeScript 7)',
    );
  });

  it('the entry exists but did not load (syntax, require(esm) with await): a "did not load" rejection, not "not recognized"', () => {
    expect(
      refusal(() =>
        selectEngine(
          'typescript',
          (id) => {
            if (id === 'typescript') {
              return { version: '7.9.0' };
            }
            throw Object.assign(new Error('top-level await'), { code: 'ERR_REQUIRE_ASYNC_MODULE' });
          },
          { version: '7.9.0', directory: '/pkg' },
        ),
      ),
    ).toBe(
      'TypeScriptCompilerError: typescript 7.9.0 (/pkg): entry typescript/sync did not load: Error: top-level await',
    );
  });
});
