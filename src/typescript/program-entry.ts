import { TypeScriptCompilerError } from '../errors/type-script-compiler.error';
import type { EngineProgram } from '../types/engine-program.type';
import type { TypeScriptEngine } from '../types/type-script-engine.type';
import type { TypeScriptProgram } from '../types/type-script-program.type';
import { PROGRAM_ENTRIES } from './program-entries.constant';

/** The engine and the program behind a `createProgram` value; a closed or foreign program is a rejection. */
export function programEntry(program: TypeScriptProgram): {
  readonly engine: TypeScriptEngine;
  readonly program: EngineProgram;
} {
  const entry = PROGRAM_ENTRIES.get(program);
  if (entry === undefined) {
    throw new TypeScriptCompilerError(
      'program is not a createProgram value of this package (a TypeScript 5.9/6.x program is passed through createProgram)',
    );
  }
  if (entry.disposed) {
    throw new TypeScriptCompilerError('the TypeScript program is already closed (dispose)');
  }
  return entry;
}
