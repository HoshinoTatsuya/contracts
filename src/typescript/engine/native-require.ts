import type { createRequire } from 'node:module';

import { hostProcess } from './host-process';

/**
 * The Node loader `require` from the file `from`. Not `import { createRequire } from
 * 'node:module'` and not `process.getBuiltinModule` of the current context: under jest
 * both are handed to the jest registry, which does not load ESM, and the programmatic API of
 * TypeScript 7 is ESM (only the Node 22.12+ loader can `require(esm)`).
 * `getBuiltinModule` of the real `process` (`hostProcess`) gives the real
 * module past the registry, and a consumer can call the package from its jest specs.
 */
export function nativeRequire(from: string): ReturnType<typeof createRequire> {
  return hostProcess().getBuiltinModule('node:module').createRequire(from);
}
