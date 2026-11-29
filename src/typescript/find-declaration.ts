import type ts from 'typescript';

import { ContractDefinitionError } from '../errors/contract-definition.error';
import type { EngineChecker } from '../types/engine-checker.type';
import type { EngineSymbol } from '../types/engine-symbol.type';
import type { EngineSyntax } from '../types/engine-syntax.type';
import type { TopLevelDeclaration as Found } from '../types/top-level-declaration.type';

/**
 * A top-level declaration by name: an interface, a type alias, an enum,
 * a constant or a function (a key builder). A re-export (`export { Dto } from
 * './dto'`, `export { Local as Dto }`, `export * from './dto'`) is unwrapped by
 * the compiler to the original declaration; one declaration reached by two
 * paths counts once. Not found or found more than once is a rejection:
 * a gate reading "the first one found" would compare a dead copy.
 *
 * `file` is the path as the caller named it: it appears in the rejection, not the file name
 * inside the compiler (TS 7 may name the file by its real path).
 */
export function findDeclaration(
  source: ts.SourceFile,
  file: string,
  name: string,
  kinds: 'type' | 'value',
  syntax: EngineSyntax,
  checker: EngineChecker,
): Found {
  const found: Found[] = [];
  // One declaration reached by two paths (`interface Dto {}` + `export { Dto }`, a named re-export next to
  // `export *`) is one, not "declared 2 times". A node is identified by file and position: in TS 7 a reference to a declaration
  // unwraps into a new node.
  const key = (node: ts.Node): string =>
    `${node.getSourceFile().fileName}:${node.pos}:${node.end}:${node.kind}`;
  const add = (node: Found | undefined): void => {
    if (node !== undefined && !found.some((known) => key(known) === key(node))) {
      found.push(node);
    }
  };
  const accepts = (node: ts.Node): node is Found =>
    syntax.isEnumDeclaration(node) ||
    (kinds === 'type' && (syntax.isInterfaceDeclaration(node) || syntax.isTypeAliasDeclaration(node))) ||
    (kinds === 'value' && (syntax.isVariableDeclaration(node) || syntax.isFunctionDeclaration(node)));
  const target = (symbol: EngineSymbol | undefined): Found | undefined => {
    const resolved = symbol === undefined ? undefined : checker.resolveAlias(symbol);
    return resolved === undefined ? undefined : checker.declarations(resolved).find(accepts);
  };
  for (const statement of source.statements) {
    if (
      (syntax.isInterfaceDeclaration(statement) ||
        syntax.isTypeAliasDeclaration(statement) ||
        syntax.isEnumDeclaration(statement) ||
        syntax.isFunctionDeclaration(statement)) &&
      statement.name?.text === name &&
      accepts(statement)
    ) {
      add(statement);
    } else if (kinds === 'value' && syntax.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (syntax.isIdentifier(declaration.name) && declaration.name.text === name) {
          add(declaration);
        }
      }
    } else if (syntax.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      if (clause === undefined) {
        // `export * from './dto'`: the name is among the module exports (the compiler unwraps chains).
        const origin =
          statement.moduleSpecifier === undefined ? undefined : checker.symbolAt(statement.moduleSpecifier);
        add(
          target(
            origin === undefined
              ? undefined
              : checker.exportsOfModule(origin).find((symbol) => checker.symbolName(symbol) === name),
          ),
        );
      } else if (syntax.isNamedExports(clause)) {
        for (const element of clause.elements) {
          if (element.name.text === name) {
            add(target(checker.symbolAt(element.name)));
          }
        }
      }
    }
  }
  const [declaration] = found;
  if (found.length !== 1 || declaration === undefined) {
    throw new ContractDefinitionError(
      name,
      file,
      found.length === 0 ? 'the declaration is not found in the file' : `declared ${found.length} times`,
    );
  }
  return declaration;
}
