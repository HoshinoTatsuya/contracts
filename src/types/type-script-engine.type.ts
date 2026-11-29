import type ts from 'typescript';

import type { EngineProgram } from './engine-program.type';
import type { EngineSyntax } from './engine-syntax.type';
import type { TypeScriptCompiler } from './type-script-compiler.type';

/**
 * The installed compiler behind the adapter: the TypeScript 5.9/6.x JS API or
 * the synchronous TS 7 API (a Go process). Chosen by the actual API of the package.
 */
export interface TypeScriptEngine {
  readonly compiler: TypeScriptCompiler;
  readonly syntax: EngineSyntax;
  /** A program from root files: the project tsconfig, always `strict`, NodeNext module defaults. */
  open(files: readonly string[], tsconfig: string | undefined): EngineProgram;
  /** Only file parsing, without import resolution and type checking. */
  parse(files: readonly string[]): {
    sourceFile(file: string): ts.SourceFile | undefined;
    dispose(): void;
  };
}
