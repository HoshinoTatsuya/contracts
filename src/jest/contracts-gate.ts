import type { ContractsGateOptions } from '../types/contracts-gate-options.type';
import type { TestRegistrar } from '../types/test-registrar.type';
import { gateChecks } from './gate-checks';
import { jestRegistrar } from './jest-registrar';

/**
 * The contracts gate in the project spec: the `gateChecks` checks as `describe`/`it`
 * (jest by default; another runner as the second argument, for example
 * `{ describe, it }` from vitest: then `@jest/globals` is not loaded at all).
 *
 * A gate that reads a second repository belongs in a separate CI job
 * (CLI `contracts check`), the one that OBTAINS it: in the default suite without
 * the second repository it would always be red, and it would be turned off.
 */
export function contractsGate(options: ContractsGateOptions, registrar?: TestRegistrar): void {
  const registry = registrar ?? jestRegistrar();
  const { title, checks } = gateChecks(options);
  registry.describe(title, () => {
    for (const check of checks) {
      registry.it(check.name, () => {
        check.run();
      });
    }
  });
}
