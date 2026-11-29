import type { TestRegistrar } from '../types/test-registrar.type';

/**
 * jest `describe`/`it` only on demand: `@jest/globals` throws
 * an exception when imported outside jest, and a static import made the subpath
 * `./jest` unusable for vitest and `node:test` even with their own functions.
 */
export function jestRegistrar(): TestRegistrar {
  const globals = require('@jest/globals') as {
    readonly describe: TestRegistrar['describe'];
    readonly it: TestRegistrar['it'];
  };
  return { describe: globals.describe, it: globals.it };
}
