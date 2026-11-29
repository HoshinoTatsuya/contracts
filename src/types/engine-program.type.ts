import type ts from 'typescript';

import type { EngineChecker } from './engine-checker.type';

/** A compiler program behind the adapter: a source by path, type checking, release. */
export interface EngineProgram {
  sourceFile(file: string): ts.SourceFile | undefined;
  readonly checker: EngineChecker;
  dispose(): void;
}
