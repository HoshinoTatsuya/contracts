import type { EngineProgram } from '../types/engine-program.type';
import type { TypeScriptEngine } from '../types/type-script-engine.type';
import type { TypeScriptProgram } from '../types/type-script-program.type';
import { createProgram } from './create-program';
import { programEntry } from './program-entry';

/**
 * Run parsing on the passed program or on our own one, built for
 * one file and released afterwards (in TS 7 it is a compiler process).
 */
export function withProgram<T>(
  input: {
    readonly file: string;
    readonly tsconfig?: string;
    readonly compiler?: string;
    readonly program?: TypeScriptProgram;
  },
  run: (engine: TypeScriptEngine, program: EngineProgram) => T,
): T {
  const program =
    input.program ??
    createProgram([input.file], {
      ...(input.tsconfig === undefined ? {} : { tsconfig: input.tsconfig }),
      ...(input.compiler === undefined ? {} : { compiler: input.compiler }),
    });
  try {
    const entry = programEntry(program);
    return run(entry.engine, entry.program);
  } finally {
    if (input.program === undefined) {
      program.dispose();
    }
  }
}
