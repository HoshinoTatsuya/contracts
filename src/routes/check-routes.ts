import { toVerdict } from '../compare/to-verdict';
import { FINDING_CODE } from '../constants/finding-code.constant';
import type { Finding } from '../types/finding.type';
import type { Verdict } from '../types/verdict.type';

/**
 * Contract routes ↔ handlers, in both directions: every route has exactly
 * one handler (zero means "no handler" for the caller, two means the one that
 * registered later answers), every handler has a contract route.
 * Where the handlers come from (the framework module graph, a registry) is decided by
 * the caller: the library judges sets, not the framework.
 *
 * Exceptions come with a reason: `unhandled` (a route legitimately without a handler here)
 * and `foreign` (a handler of a foreign contract). An entry that has nothing left to
 * cover is a violation: a stale allowance would cover the next one.
 */
export function checkRoutes(input: {
  readonly declared: readonly string[];
  readonly handled: readonly string[];
  readonly unhandled?: Readonly<Record<string, string>>;
  readonly foreign?: Readonly<Record<string, string>>;
}): Verdict {
  const violations: Finding[] = [];
  const counts = new Map<string, number>();
  for (const route of input.handled) {
    counts.set(route, (counts.get(route) ?? 0) + 1);
  }
  const declared = new Set(input.declared);
  const unhandled = input.unhandled ?? {};
  const foreign = input.foreign ?? {};
  const add = (route: string, code: Finding['code'], message: string): void => {
    violations.push({ contract: route, code, path: '', message: `route "${route}": ${message}` });
  };
  for (const route of declared) {
    const count = counts.get(route) ?? 0;
    if (count === 0 && !Object.hasOwn(unhandled, route)) {
      add(route, FINDING_CODE.routeUnhandled, 'declared in the contract, there is no handler');
    } else if (count > 0 && Object.hasOwn(unhandled, route)) {
      add(
        route,
        FINDING_CODE.routeUnhandled,
        'recorded as unhandled, but there is a handler: the entry is stale',
      );
    }
    if (count > 1) {
      add(route, FINDING_CODE.routeDuplicated, `${count} handlers`);
    }
  }
  for (const route of counts.keys()) {
    if (!declared.has(route) && !Object.hasOwn(foreign, route)) {
      add(route, FINDING_CODE.routeUndeclared, 'there is a handler, the contract has no such route');
    } else if (!declared.has(route) && (counts.get(route) ?? 0) > 1) {
      add(route, FINDING_CODE.routeDuplicated, `${counts.get(route)} handlers`);
    }
  }
  for (const route of Object.keys(unhandled)) {
    if (!declared.has(route)) {
      add(
        route,
        FINDING_CODE.routeUnhandled,
        'recorded as unhandled, but the contract does not have it: the entry is stale',
      );
    }
  }
  for (const route of Object.keys(foreign)) {
    if (!counts.has(route) || declared.has(route)) {
      add(
        route,
        FINDING_CODE.routeUndeclared,
        'recorded as foreign, but there is no handler or the route is our own: the entry is stale',
      );
    }
  }
  return toVerdict(violations, [], []);
}
