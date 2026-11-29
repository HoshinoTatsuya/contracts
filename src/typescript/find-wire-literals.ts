import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import type ts from 'typescript';

import { TypeScriptCompilerError } from '../errors/type-script-compiler.error';
import type { WireLiteralScan } from '../types/wire-literal-scan.type';
import { loadTypeScript } from './engine/load-type-script';

/**
 * Wire strings written in code as a LITERAL instead of a reference to the
 * contract: this is how the values drift apart again: somebody writes a queue name
 * as a string nearby, the compiler stays silent, and the jobs go to a queue nobody
 * consumes. String literals of the parse tree are searched (comments and
 * import paths do not count) that equal a value entirely.
 *
 * `files` in the result is how many files were looked at: "zero violations" on an empty
 * sample is indistinguishable from a clean tree, the caller must check it too.
 *
 * Parsing is done by the installed `typescript` (5.9/6.x in process, 7.x with one
 * compiler process for the whole walk, without import resolution).
 */
export function findWireLiterals(input: {
  readonly root: string;
  readonly values: readonly string[];
  /** Which files to look at (a path from the root with `/`); all TypeScript sources by default. */
  readonly include?: (file: string) => boolean;
  /**
   * Files where the values are DECLARED (the `defineContract` module, a constants dictionary;
   * a path from the root with `/`): a literal there is a definition, not a violation. Without
   * this list the declaration file shows up in the findings.
   */
  readonly declaredIn?: readonly string[];
  /** A compiler package instead of `typescript` (see `createProgram`). */
  readonly compiler?: string;
}): WireLiteralScan {
  const declared = new Set(input.declaredIn ?? []);
  const values = new Set(input.values.filter((value) => value !== ''));
  const hits: Array<{ file: string; line: number; value: string }> = [];
  const selected: Array<{ readonly file: string; readonly path: string }> = [];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') {
        continue;
      }
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      if (!/\.(?:ts|tsx|mts|cts)$/.test(entry.name) || entry.name.endsWith('.d.ts')) {
        continue;
      }
      const file = relative(input.root, path).split(sep).join('/');
      if ((input.include !== undefined && !input.include(file)) || declared.has(file)) {
        continue;
      }
      selected.push({ file, path });
    }
  };
  walk(input.root);
  if (selected.length === 0 || values.size === 0) {
    return { files: selected.length, hits };
  }
  const engine = loadTypeScript(input.compiler);
  const { syntax } = engine;
  const parsed = engine.parse(selected.map(({ path }) => path));
  try {
    for (const { file, path } of selected) {
      const source = parsed.sourceFile(path);
      if (source === undefined) {
        throw new TypeScriptCompilerError(
          `typescript ${engine.compiler.version} (${engine.compiler.directory}): file not parsed: ${path}`,
        );
      }
      const visit = (node: ts.Node): void => {
        if (
          (syntax.isStringLiteral(node) || syntax.isNoSubstitutionTemplateLiteral(node)) &&
          values.has(node.text) &&
          !syntax.isImportDeclaration(node.parent) &&
          !syntax.isExportDeclaration(node.parent) &&
          !syntax.isExternalModuleReference(node.parent) &&
          !(syntax.isLiteralTypeNode(node.parent) && syntax.isImportTypeNode(node.parent.parent))
        ) {
          hits.push({
            file,
            line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
            value: node.text,
          });
        }
        node.forEachChild(visit);
      };
      visit(source);
    }
  } finally {
    parsed.dispose();
  }
  return { files: selected.length, hits };
}
