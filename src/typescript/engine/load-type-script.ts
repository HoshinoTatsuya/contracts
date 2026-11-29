import { join } from 'node:path';

import { TypeScriptCompilerError } from '../../errors/type-script-compiler.error';
import type { TypeScriptEngine } from '../../types/type-script-engine.type';
import { loadCompilerPackage } from './load-compiler-package';
import { TYPE_SCRIPT_API } from './type-script-api.constant';

/**
 * The compiler that takes the shape. Without a name it is the `typescript` visible to
 * the package (a peer dependency): JS API 5.9/6.x or the synchronous 7.0/7.1 API, by the
 * actual shape of the package. If there is no `typescript` or its API shape is unfamiliar
 * (a future 7.x will move the unstable API again), the fallback is
 * `@typescript/typescript6` (the former JS API, TypeScript 6) if it is
 * installed; otherwise a rejection with both reasons. With a name (an alias like
 * `typescript-7`) it is exactly that package from the current process directory, without
 * a fallback: a named compiler must not be substituted.
 *
 * It is loaded on the first call, not on importing the subpath: without `typescript`
 * the subpath imports, and the call is a rejection with a reason.
 */
export function loadTypeScript(compiler?: string): TypeScriptEngine {
  if (compiler !== undefined) {
    return loadCompilerPackage(compiler, join(process.cwd(), 'package.json'));
  }
  try {
    return loadCompilerPackage('typescript', __filename);
  } catch (error) {
    if (!(error instanceof TypeScriptCompilerError)) {
      throw error;
    }
    try {
      return loadCompilerPackage(TYPE_SCRIPT_API.fallback, __filename);
    } catch (fallback) {
      if (!(fallback instanceof TypeScriptCompilerError)) {
        throw fallback;
      }
      throw new TypeScriptCompilerError(
        `${error.message}; the fallback ${TYPE_SCRIPT_API.fallback} does not fit either: ${fallback.message}. ` +
          'typescript 5.9, 6.x or 7.0–7.1 or @typescript/typescript6 is required',
        { cause: error },
      );
    }
  }
}
