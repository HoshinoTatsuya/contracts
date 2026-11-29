/**
 * The TypeScript compiler that takes the shape does not fit: the package is not
 * found, its programmatic API has an unfamiliar shape (TS 7 calls its API
 * unstable, and the shape changes between minors) or the compiler process did not
 * start. The rejection names the version, the package directory and what was missing,
 * not a `TypeError` from deep inside parsing.
 */
export class TypeScriptCompilerError extends Error {
  public override readonly name = 'TypeScriptCompilerError';

  public constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
  }
}
