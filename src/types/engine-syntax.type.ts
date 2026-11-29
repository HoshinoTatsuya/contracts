import type ts from 'typescript';

import type { SYNTAX_GUARDS } from '../typescript/engine/syntax-guards.constant';

/**
 * The parse tree facade: node kind checks and kind dictionaries. The node types come from
 * TypeScript 5.9 (only for compiling the package): in TS 7 the nodes have the same shape
 * (`kind`, `parent`, `name`, `initializer`, `getText`…), and the kind numbers are taken
 * from the dictionaries of the installed compiler, not from constants.
 */
export type EngineSyntax = Pick<typeof ts, (typeof SYNTAX_GUARDS)[number]> & {
  readonly SyntaxKind: typeof ts.SyntaxKind;
  readonly NodeFlags: typeof ts.NodeFlags;
};
