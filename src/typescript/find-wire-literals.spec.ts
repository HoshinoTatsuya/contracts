import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { findWireLiterals } from './find-wire-literals';
import { COMPILERS } from './testing/compilers.fixture';

/**
 * The tree walk and the literal selection, on a tree where every rule has
 * a case that it alone distinguishes: a nested directory (a path with `/`),
 * skipped directories, `.d.ts`, an extension not at the end of the name, a non-TypeScript
 * file, the declaration file; twin literals that are NOT findings
 * (import/re-export/`require`/`import()` paths in a type, an identifier with the same
 * text, another literal, an empty string), and those that are (a template without
 * substitutions, a literal type).
 */
const root = mkdtempSync(join(tmpdir(), 'contracts-wire-literals-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const write = (file: string, text: string): void => {
  const parts = file.split('/');
  mkdirSync(join(root, ...parts.slice(0, -1)), { recursive: true });
  writeFileSync(join(root, ...parts), text);
};

beforeAll(() => {
  write(
    'src/a.ts',
    [
      "import x from 'q:v';",
      "export { y } from 'q:v';",
      "import r = require('q:v');",
      "type I = import('q:v').X;",
      "const s = 'q:v';",
      'const t = `q:v`;',
      "type L = 'q:v';",
      "const other = 'other';",
      "const empty = '';",
      'const ident = 1;',
    ].join('\n'),
  );
  write('src/nested/deep.ts', "export const n = 'q:v';");
  write('src/contracts.ts', "export const QUEUE = 'q:v';");
  for (const skipped of ['node_modules/pkg/index.ts', '.git/x.ts', 'dist/out.ts']) {
    write(skipped, "export const z = 'q:v';");
  }
  write('types.d.ts', "declare const d: 'q:v';");
  write('notes.ts.txt', "const n = 'q:v';");
  write('readme.md', "'q:v'");
});

describe.each(COMPILERS)('findWireLiterals: walk and selection: %s (%s)', (compiler) => {
  // The directory walk order depends on the file system: a sorted list is compared.
  const sorted = <T extends { file: string; line: number }>(hits: readonly T[]): T[] =>
    [...hits].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);

  it('findings are only value literals in TypeScript sources, the path from the root with /', () => {
    const scan = findWireLiterals({
      compiler,
      root,
      values: ['q:v', '', 'ident'],
      declaredIn: ['src/contracts.ts'],
    });
    expect({ files: scan.files, hits: sorted(scan.hits) }).toEqual({
      files: 2,
      hits: [
        { file: 'src/a.ts', line: 5, value: 'q:v' },
        { file: 'src/a.ts', line: 6, value: 'q:v' },
        { file: 'src/a.ts', line: 7, value: 'q:v' },
        { file: 'src/nested/deep.ts', line: 1, value: 'q:v' },
      ],
    });
  });

  it('without declaredIn the declaration file is a finding too', () => {
    const { files, hits } = findWireLiterals({ compiler, root, values: ['q:v'] });
    expect(files).toBe(3);
    expect(hits).toContainEqual({ file: 'src/contracts.ts', line: 1, value: 'q:v' });
  });
});
