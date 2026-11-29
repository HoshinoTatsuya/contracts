import type { TypeScriptOptions } from '../types/type-script-options.type';
import type { TypeScriptProgram } from '../types/type-script-program.type';
import { loadTypeScript } from './engine/load-type-script';
import { PROGRAM_ENTRIES } from './program-entries.constant';

/**
 * A TypeScript program for taking shapes: one build for several
 * `shapeFromTypeScript`/`wireFromTypeScript` calls. The compiler is the installed
 * `typescript` (5.9/6.x: the JS API in process, 7.x: a Go compiler
 * process), chosen by its actual API. The project tsconfig (path aliases,
 * `moduleResolution`, `allowJs`, `target`), but always `strict`: without
 * `strictNullChecks` the compiler erases `null` and `undefined` from types, and
 * field optionality would disappear from the snapshot. A string instead of options is the path to
 * tsconfig.
 *
 * The program is released by `dispose()`: in TS 7 this stops the process.
 */
export function createProgram(
  files: readonly string[],
  options: TypeScriptOptions | string = {},
): TypeScriptProgram {
  const { tsconfig, compiler } =
    typeof options === 'string' ? { tsconfig: options, compiler: undefined } : options;
  const engine = loadTypeScript(compiler);
  const program = engine.open(files, tsconfig);
  const entry = { engine, program, disposed: false };
  const handle: TypeScriptProgram = Object.freeze({
    compiler: engine.compiler,
    dispose: (): void => {
      if (!entry.disposed) {
        entry.disposed = true;
        program.dispose();
      }
    },
  });
  PROGRAM_ENTRIES.set(handle, entry);
  return handle;
}
