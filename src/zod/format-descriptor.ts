import { patternLiteral } from '../shape/pattern-literal';
import { stableJson } from '../shape/stable-json';
import type { ZodDef } from '../types/zod-def.type';

/**
 * A string format in the snapshot is the name, the parameters AND what checks it: `uuid`
 * and `uuid{"version":"v4"}`, `datetime{"offset":true,"precision":0}`,
 * `url{"protocol":"/^https$/"}` are different rules, and one name for both gave
 * "compatible" where the reader rejects.
 *
 * The regular expression of a format (`pattern`) is ALWAYS written, including
 * the zod default: it changes from minor to minor (`ulid` 4.4 → 4.6, `cuid`,
 * `emoji`, `e164`), and sides on different zod minors accept different things with
 * the same name. A built-in format that zod also checks with a function
 * (`url`, `jwt`, `ipv6`, `cidrv6`, `base64`, `iban`…) is not described by an
 * expression: the zod version goes into the record (`"zod":"4.6.5"`): another version is
 * "not proven", not a silent "compatible". So a zod update may
 * change the snapshot: it is a change of acceptance, and it is visible in the diff.
 *
 * Default parameters (`false`, `null`, no value) and service fields of the
 * description (`checks` of a chain, `when`, `error`…) do not go into the record.
 * A custom format `z.stringFormat(name, function)` is `opaque`: the snapshot does not know what the function
 * accepts, and a built-in name does not hide it.
 */
export function formatDescriptor(
  check: ZodDef,
  instance?: unknown,
  zodVersion?: string,
): { readonly format: string; readonly opaque: boolean } {
  // Built-in formats that zod checks ONLY by an expression: the expression in the record describes them entirely.
  const patternOnly = new Set([
    'email',
    'emoji',
    'uuid',
    'guid',
    'nanoid',
    'cuid',
    'cuid2',
    'ulid',
    'xid',
    'ksuid',
    'ipv4',
    'mac',
    'cidrv4',
    'e164',
    'hostname',
    'hex',
    'datetime',
    'date',
    'time',
    'duration',
    'lowercase',
    'uppercase',
    'starts_with',
    'ends_with',
    'includes',
    'currency_code',
  ]);
  const format = String(check.format);
  const hash = /^(?:md5|sha1|sha256|sha384|sha512)_(?:hex|base64|base64url)$/.test(format);
  const skip = new Set([
    'check',
    'checks',
    'coerce',
    'type',
    'format',
    'abort',
    'when',
    'error',
    'message',
    'fn',
    'pattern',
    '_zod',
  ]);
  const params: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(check)) {
    if (skip.has(key) || value === undefined || value === null || value === false) {
      continue;
    }
    params[key] = value instanceof RegExp ? patternLiteral(value.source, value.flags) : value;
  }
  const traits = (instance as { _zod?: { traits?: unknown } } | undefined)?._zod?.traits;
  // A format assembled through stringFormat (a custom one, or the built-in hostname/hex): described by its expression or function.
  const custom = traits instanceof Set && traits.has('$ZodCustomStringFormat');
  const pattern = check.pattern instanceof RegExp ? check.pattern : undefined;
  if (pattern !== undefined) {
    params.pattern = patternLiteral(pattern.source, pattern.flags);
  }
  if (!custom && !patternOnly.has(format) && !hash) {
    params.zod = zodVersion ?? 'unknown';
  }
  const callable = (value: unknown): boolean => typeof value === 'function' || typeof value === 'symbol';
  const shown = Object.fromEntries(Object.entries(params).filter(([, value]) => !callable(value)));
  return {
    format: Object.keys(shown).length === 0 ? format : `${format}${stableJson(shown)}`,
    // A custom check function and a function parameter stay outside the snapshot.
    opaque: (custom && pattern === undefined) || Object.values(params).some(callable),
  };
}
