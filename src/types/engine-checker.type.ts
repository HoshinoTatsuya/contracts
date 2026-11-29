import type ts from 'typescript';

import type { ElementKind } from './element-kind.type';
import type { EngineSymbol } from './engine-symbol.type';
import type { EngineType } from './engine-type.type';
import type { TypeView } from './type-view.type';

/**
 * Type checking behind the adapter: exactly what shape and value parsing needs,
 * the same in TS 5.9/6.x and TS 7. The differences (flags, reference declarations, the value
 * of a boolean literal, the index signature field) are covered by the adapter, not by shared code.
 */
export interface EngineChecker {
  symbolAt(node: ts.Node): EngineSymbol | undefined;
  /** An alias (import, re-export) gives its target; not an alias gives the symbol itself; an unresolved target gives `undefined`. */
  resolveAlias(symbol: EngineSymbol): EngineSymbol | undefined;
  exportsOfModule(module: EngineSymbol): readonly EngineSymbol[];
  shorthandValueSymbol(node: ts.ShorthandPropertyAssignment): EngineSymbol | undefined;
  symbolName(symbol: EngineSymbol): string;
  escapedName(symbol: EngineSymbol): string;
  symbolIs(symbol: EngineSymbol, what: 'alias' | 'optional' | 'method' | 'accessor'): boolean;
  declarations(symbol: EngineSymbol): readonly ts.Node[];
  valueDeclaration(symbol: EngineSymbol): ts.Node | undefined;
  constantValue(node: ts.EnumMember): string | number | undefined;
  typeAt(node: ts.Node): EngineType;
  typeOfSymbolAt(symbol: EngineSymbol, node: ts.Node): EngineType;
  typeToString(type: EngineType): string;
  view(type: EngineType): TypeView;
  typeSymbol(type: EngineType): EngineSymbol | undefined;
  /** A string, number, boolean or bigint-like type (including a literal): a branded primitive. */
  isPrimitiveLike(type: EngineType): boolean;
  isArray(type: EngineType): boolean;
  isTuple(type: EngineType): boolean;
  typeArguments(type: EngineType): readonly EngineType[];
  tupleElements(type: EngineType): readonly ElementKind[];
  properties(type: EngineType): readonly EngineSymbol[];
  indexInfos(type: EngineType): ReadonlyArray<{ readonly key: EngineType; readonly value: EngineType }>;
  /** Has a call or construct signature. */
  isCallable(type: EngineType): boolean;
  /** The node is declared in the standard library (`lib.*.d.ts`). */
  isDefaultLibrary(node: ts.Node): boolean;
}
