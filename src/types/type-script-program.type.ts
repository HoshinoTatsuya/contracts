import type { TypeScriptCompiler } from './type-script-compiler.type';

/**
 * A TypeScript program built by `createProgram`: one build for several
 * `shapeFromTypeScript`/`wireFromTypeScript` calls. Our own wrapper, not a type of the
 * `typescript` package: TS 7 has no former JS API, and the package declarations must not
 * reference its types.
 */
export interface TypeScriptProgram {
  readonly compiler: TypeScriptCompiler;
  /**
   * Release the program. In TS 7 this stops the compiler process; in 5.9/6.x
   * it releases the references. A repeated call does nothing; a call with a closed
   * program is a rejection.
   */
  dispose(): void;
}
