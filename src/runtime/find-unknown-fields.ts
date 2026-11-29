import { isPlainObject } from './is-plain-object';

/**
 * Input fields that are absent from the parsed output: what the schema silently
 * dropped. The input and the output of one parse are compared, so for unions
 * exactly the variant the schema chose is taken into account.
 *
 * The walk uses an explicit stack, not recursion: a payload under `z.unknown()` can be
 * deeper than the call stack (JSON.parse survives it). A value that the schema
 * passed through as the same object (`unknown`, extra fields of an open object) is not
 * walked at all: the schema could not drop anything from it.
 *
 * `collapse`: array indexes collapse into `[]`, repeats are removed
 * (`items[].extra` once for the whole array): this makes the paths fit a metric
 * label. `unaligned` gets the paths where the input and the output cannot be matched
 * (a class instance, an array of another length, an object against an array): there
 * "nothing extra found" does not mean "nothing extra".
 */
export function findUnknownFields(
  input: unknown,
  output: unknown,
  options: { readonly collapse?: boolean; readonly unaligned?: (path: string) => void } = {},
): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const report = (path: string): void => {
    if (!seen.has(path)) {
      seen.add(path);
      found.push(path);
    }
  };
  const stack: Array<readonly [unknown, unknown, string]> = [[input, output, '']];
  while (stack.length > 0) {
    const [from, to, path] = stack.pop() as readonly [unknown, unknown, string];
    if (from === to) {
      continue;
    }
    if (isPlainObject(from) && isPlainObject(to)) {
      const children: Array<readonly [unknown, unknown, string]> = [];
      for (const key of Object.keys(from)) {
        if (from[key] === undefined) {
          continue;
        }
        const child = path === '' ? key : `${path}.${key}`;
        if (Object.hasOwn(to, key)) {
          children.push([from[key], to[key], child]);
        } else {
          report(child);
        }
      }
      for (let index = children.length - 1; index >= 0; index -= 1) {
        stack.push(children[index] as readonly [unknown, unknown, string]);
      }
    } else if (Array.isArray(from) && Array.isArray(to) && from.length === to.length) {
      const children: Array<readonly [unknown, unknown, string]> = [];
      for (let index = 0; index < from.length; index += 1) {
        children.push([from[index], to[index], `${path}[${options.collapse === true ? '' : index}]`]);
      }
      for (let index = children.length - 1; index >= 0; index -= 1) {
        stack.push(children[index] as readonly [unknown, unknown, string]);
      }
    } else if (
      typeof from === 'object' &&
      from !== null &&
      (Array.isArray(from) ? from.length > 0 : Object.keys(from).length > 0)
    ) {
      // The input has something to lose, and the output cannot be matched with it.
      options.unaligned?.(path);
    }
  }
  return found;
}
