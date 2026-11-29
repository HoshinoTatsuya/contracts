import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { TypeScriptCompilerError } from '../../errors/type-script-compiler.error';
import type { TypeScriptEngine } from '../../types/type-script-engine.type';
import { ENGINE_CACHE } from './engine-cache.constant';
import { nativeRequire } from './native-require';
import { selectEngine } from './select-engine';

/**
 * The compiler package `name` resolved from the file `from`, and the engine by its
 * actual API (cached by the package's package.json). No package is a "not found"
 * rejection, an unfamiliar API shape is a "not recognized" rejection.
 */
export function loadCompilerPackage(name: string, from: string): TypeScriptEngine {
  const load = nativeRequire(from);
  let main: string;
  try {
    main = load.resolve(name);
  } catch (error) {
    throw new TypeScriptCompilerError(`package ${name} is not found from ${dirname(from)}`, { cause: error });
  }
  // The package's package.json is the nearest one up from the entry that has a name (the TS 7 entry is lib/version.cjs, in 5.9/6.x it is
  // lib/typescript.js); a subdirectory package.json like `{"type":"module"}` carries no name and is skipped.
  const named = (directory: string): boolean =>
    existsSync(join(directory, 'package.json')) &&
    typeof (JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as { name?: unknown }).name ===
      'string';
  let directory = dirname(main);
  while (!named(directory) && dirname(directory) !== directory) {
    directory = dirname(directory);
  }
  const manifest = join(directory, 'package.json');
  const cached = ENGINE_CACHE.get(manifest);
  if (cached !== undefined) {
    return cached;
  }
  const { version } = JSON.parse(readFileSync(manifest, 'utf8')) as { version?: unknown };
  const engine = selectEngine(name, (id) => load(id), { version: String(version), directory });
  ENGINE_CACHE.set(manifest, engine);
  return engine;
}
