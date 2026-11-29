import type { EngineProgram } from '../types/engine-program.type';
import type { TypeScriptEngine } from '../types/type-script-engine.type';
import type { TypeScriptProgram } from '../types/type-script-program.type';

/**
 * What stands behind a program returned by `createProgram`: the engine and its
 * program. From the outside a program has only `compiler` and `dispose`: compiler
 * internals do not get into the package declarations.
 */
export const PROGRAM_ENTRIES = new WeakMap<
  TypeScriptProgram,
  { readonly engine: TypeScriptEngine; readonly program: EngineProgram; disposed: boolean }
>();
