import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

/**
 * The declarations a consumer sees (from the exports map entries along
 * relative imports) do not reference the `typescript` package: in TS 7 its
 * entry is only the version, and `ts.Program`/`ts.Node` in the declarations would give TS2694
 * with `skipLibCheck: false`. Internal adapter modules describe nodes
 * with 5.9 types: their declarations are unreachable for a consumer, and this is checked
 * right here, by a walk, not by a list of files.
 *
 * The built `dist` is required (`pnpm test` builds it first).
 */
const ROOT = join(__dirname, '..', '..');
const ENTRIES = ['dist/index.d.ts', 'dist/typescript/index.d.ts', 'dist/jest/index.d.ts'];
const SPECIFIER =
  /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*|<reference\s+(?:path|types)=)["']([^"']+)["']/g;

const reachable = (): Map<string, string[]> => {
  const seen = new Map<string, string[]>();
  const queue = ENTRIES.map((entry) => join(ROOT, entry));
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    if (seen.has(file)) {
      continue;
    }
    const text = readFileSync(file, 'utf8');
    const specifiers = [...text.matchAll(SPECIFIER)].map((match) => match[1] ?? '');
    seen.set(file, specifiers);
    for (const specifier of specifiers.filter((value) => value.startsWith('.'))) {
      const base = resolve(dirname(file), specifier).replace(/\.js$/, '');
      const target = [`${base}.d.ts`, join(base, 'index.d.ts')].find((candidate) => existsSync(candidate));
      if (target === undefined) {
        throw new Error(`${relative(ROOT, file)}: import ${specifier} is not found among the declarations`);
      }
      queue.push(target);
    }
  }
  return seen;
};

describe('package declarations without typescript types', () => {
  it('no declaration reachable from the entries imports typescript', () => {
    const found = reachable();
    const offenders = [...found]
      .filter(([, specifiers]) =>
        specifiers.some((value) => value === 'typescript' || value.startsWith('typescript/')),
      )
      .map(([file]) => relative(ROOT, file));
    expect(offenders).toEqual([]);
    // The sample did not degenerate: measured on 17.11.2026, 77 declarations, among them the subpath entry and its program.
    expect(found.size).toBeGreaterThan(60);
    expect([...found.keys()].map((file) => relative(ROOT, file))).toEqual(
      expect.arrayContaining([
        'dist/typescript/create-program.d.ts',
        'dist/types/type-script-program.type.d.ts',
      ]),
    );
  });

  it('control: an internal adapter module imports typescript; the walk finds it if it is reachable', () => {
    const internal = readFileSync(join(ROOT, 'dist/types/engine-checker.type.d.ts'), 'utf8');
    expect([...internal.matchAll(SPECIFIER)].map((match) => match[1])).toContain('typescript');
    expect(reachable().has(join(ROOT, 'dist/types/engine-checker.type.d.ts'))).toBe(false);
  });
});
