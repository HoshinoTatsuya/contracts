/**
 * `--key value`, `--key=value` and `--flag` (without a value if the next argument is also
 * a flag or there are no more arguments). An unknown key or a positional argument is
 * a rejection: a typo in a flag name must not silently turn the check off. A repeated
 * flag is a rejection too, not "the last one wins".
 */
export function parseFlags(
  args: readonly string[],
  allowed: readonly string[],
  booleans: readonly string[] = [],
): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] as string;
    if (!arg.startsWith('--')) {
      throw new Error(`extra argument "${arg}"`);
    }
    // `--key=value` is the same as `--key value`.
    const equals = arg.indexOf('=');
    const name = equals === -1 ? arg.slice(2) : arg.slice(2, equals);
    const inline = equals === -1 ? undefined : arg.slice(equals + 1);
    if (!allowed.includes(name) && !booleans.includes(name)) {
      throw new Error(`unknown flag --${name}`);
    }
    if (Object.hasOwn(flags, name)) {
      throw new Error(`flag --${name} is given twice: which value was meant cannot be guessed`);
    }
    if (booleans.includes(name)) {
      if (inline !== undefined) {
        throw new Error(`flag --${name} takes no value, but "${inline}" was passed`);
      }
      flags[name] = 'true';
      continue;
    }
    if (inline !== undefined) {
      if (inline === '') {
        throw new Error(`flag --${name} has no value`);
      }
      flags[name] = inline;
      continue;
    }
    const value = args[index + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`flag --${name} has no value`);
    }
    flags[name] = value;
    index += 1;
  }
  return flags;
}
