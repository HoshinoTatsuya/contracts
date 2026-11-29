/**
 * A regular expression from a snapshot literal `/source/flags` (`patternLiteral`),
 * with exactly the flags the schema checks it with. Not a literal or
 * an unparseable expression gives `null`: the caller decides whether that is a rejection or a violation.
 */
export function regexOf(literal: string): RegExp | null {
  const match = /^\/([\s\S]*)\/([imsuvy]*)$/.exec(literal);
  if (match === null) {
    return null;
  }
  try {
    return new RegExp(match[1] as string, match[2] as string);
  } catch {
    return null;
  }
}
