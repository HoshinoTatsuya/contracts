import type ts from 'typescript';

/**
 * A top-level declaration that `findDeclaration` can find. The node types
 * come from TypeScript 5.9 (only for building the package): in TS 7 the nodes have the same shape.
 */
export type TopLevelDeclaration =
  | ts.InterfaceDeclaration
  | ts.TypeAliasDeclaration
  | ts.EnumDeclaration
  | ts.VariableDeclaration
  | ts.FunctionDeclaration;
