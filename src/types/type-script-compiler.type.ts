/** The compiler that took the shape: the installed package version and the kind of its programmatic API. */
export interface TypeScriptCompiler {
  /** The package version (the `version` field of its entry). */
  readonly version: string;
  /**
   * `classic` is the TypeScript 5.9/6.x JS API in this process; `native` is
   * the Go compiler (TypeScript 7) as a separate process through its
   * synchronous API.
   */
  readonly api: 'classic' | 'native';
  /** The package directory the compiler was loaded from. */
  readonly directory: string;
}
