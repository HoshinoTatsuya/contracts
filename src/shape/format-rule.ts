import { regexOf } from './regex-of';

/**
 * The expression by which zod checks a format ENTIRELY, from the format record
 * (`uuid{"pattern":"/…/"}`). A format that zod also checks with a function
 * (the record holds the zod version), a format without an expression and an unparseable record give
 * `undefined`: the snapshot has nothing to check it with.
 */
export function formatRule(format: string): RegExp | undefined {
  const brace = format.indexOf('{');
  if (brace < 0) {
    return undefined;
  }
  try {
    const params = JSON.parse(format.slice(brace)) as Record<string, unknown>;
    return typeof params.pattern === 'string' && params.zod === undefined
      ? (regexOf(params.pattern) ?? undefined)
      : undefined;
  } catch {
    return undefined;
  }
}
