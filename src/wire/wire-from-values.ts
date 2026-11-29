import { ContractDefinitionError } from '../errors/contract-definition.error';
import { describeThrown } from '../runtime/describe-thrown';
import { setOwn } from '../shape/set-own';
import type { WireValue } from '../types/wire-value.type';

/**
 * Wire values by path: nested objects through a dot (`keys.lock`),
 * arrays by index (`statuses[0]`). A function is a key builder: it is called
 * with the substitutions `${0}`, `${1}` according to the number of parameters and must return a string
 * (`(id) => \`scan:lock:${id}\`` → `scan:lock:${0}`); a builder that
 * computes something from the argument (a hash, branching) gives a value that does not look like
 * a key, and that is visible in the snapshot. A value without a wire shape (a symbol, NaN,
 * infinity, a class) is a rejection.
 */
export function wireFromValues(wire: unknown, contract = 'contract'): Record<string, WireValue> {
  const values: Record<string, WireValue> = {};
  const seen = new Set<unknown>();

  const visit = (path: string, value: unknown): void => {
    const fail = (detail: string): never => {
      throw new ContractDefinitionError(contract, `wire:${path}`, detail);
    };
    // The key "a.b" and a nested a: { b } give the same path: the second value would silently overwrite the first.
    const put = (entry: WireValue): void => {
      if (Object.hasOwn(values, path)) {
        fail('two values give the same path (a key with a dot or brackets next to a nested object)');
      }
      setOwn(values, path, entry);
    };
    if (typeof value === 'string') {
      put({ type: 'string', value });
    } else if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        fail(`a number without a JSON form: ${value}`);
      }
      put({ type: 'number', value });
    } else if (typeof value === 'boolean') {
      put({ type: 'boolean', value });
    } else if (value === null) {
      put({ type: 'null' });
    } else if (typeof value === 'function') {
      const arity = value.length;
      // `length` does not count parameters with a default value and rest: such a builder
      // would be recorded with the default instead of a substitution, so it is a rejection, not a wrong template.
      // The parameter list in parentheses; an arrow without parentheses (`id => …`) is one simple parameter.
      const params = /^[^(=]*\(([^)]*)\)/.exec(Function.prototype.toString.call(value))?.[1] ?? '';
      if (/[=.]/.test(params)) {
        fail(
          'the key builder has a default parameter or rest: the number of substitutions cannot be determined',
        );
      }
      let rendered: unknown;
      try {
        rendered = (value as (...args: string[]) => unknown)(
          ...Array.from({ length: arity }, (_, index) => `\${${index}}`),
        );
      } catch (error) {
        fail(
          `the key builder failed on the substitutions \${0}…: ${describeThrown(error, 'message')}; it computes from the argument instead of assembling a string`,
        );
        return;
      }
      if (typeof rendered !== 'string') {
        fail(`the key builder returned a non-string: ${typeof rendered}`);
      }
      put({ type: 'template', arity, value: rendered as string });
    } else if (typeof value === 'object') {
      // seen is the current walk path, not everything met: a shared sub-object in two places is not a cycle.
      if (seen.has(value)) {
        fail('a circular reference');
      }
      seen.add(value);
      if (Array.isArray(value)) {
        value.forEach((inner, index) => {
          visit(`${path}[${index}]`, inner);
        });
      } else {
        const prototype = Object.getPrototypeOf(value) as unknown;
        if (prototype !== Object.prototype && prototype !== null) {
          fail('a wire value is not a plain object');
        }
        for (const key of Object.keys(value)) {
          visit(path === '' ? key : `${path}.${key}`, (value as Record<string, unknown>)[key]);
        }
      }
      seen.delete(value);
    } else {
      fail(`a value without a wire shape: ${typeof value}`);
    }
  };

  visit('', wire ?? {});
  return values;
}
