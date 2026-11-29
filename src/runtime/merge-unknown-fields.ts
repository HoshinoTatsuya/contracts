import { CONTRACT_FORMAT } from '../constants/contract-format.constant';
import { ContractPayloadError } from '../errors/contract-payload.error';
import { setOwn } from '../shape/set-own';
import { isPlainObject } from './is-plain-object';

/**
 * The parse output with the input fields dropped by the schema put back.
 *
 * Fields are written as own properties (`setOwn`): the `__proto__` key from
 * the payload (`JSON.parse` makes it an ordinary field) stays a field and does not
 * become the prototype of the result; otherwise `data.isAdmin` would be read from
 * the sent prototype. A value that the schema passed through as the same object
 * is not walked: the walk depth is limited by the schema, not by the payload; deeper than
 * `CONTRACT_FORMAT.MAX_SHAPE_DEPTH` is a `ContractPayloadError`, not
 * a stack overflow.
 */
export function mergeUnknownFields(
  output: unknown,
  input: unknown,
  contract = 'contract',
  depth = 0,
): unknown {
  if (output === input) {
    return output;
  }
  if (depth > CONTRACT_FORMAT.MAX_SHAPE_DEPTH) {
    throw new ContractPayloadError(contract, [
      { path: '', message: `nesting deeper than ${CONTRACT_FORMAT.MAX_SHAPE_DEPTH} levels` },
    ]);
  }
  if (isPlainObject(input) && isPlainObject(output)) {
    // A spread copies own fields without the prototype setter; `__proto__` is the only key
    // whose assignment changes the prototype, so only it is written through `setOwn` (faster on large payloads).
    const merged: Record<string, unknown> = { ...output };
    for (const key of Object.keys(input)) {
      const value = Object.hasOwn(output, key)
        ? mergeUnknownFields(output[key], input[key], contract, depth + 1)
        : input[key];
      if (key === '__proto__') {
        setOwn(merged, key, value);
      } else {
        merged[key] = value;
      }
    }
    return merged;
  }
  if (Array.isArray(input) && Array.isArray(output) && input.length === output.length) {
    return output.map((item, index) => mergeUnknownFields(item, input[index], contract, depth + 1));
  }
  return output;
}
