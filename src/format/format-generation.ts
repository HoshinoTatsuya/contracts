/**
 * The format generation by the document tag: `contracts-snapshot/2` → 2 if the base
 * of the tag (`contracts-snapshot`) is the same as that of `canonical`. Documents written
 * before 0.4.0 carry the same tag with a namespace prefix
 * (`<scope>-contracts-snapshot/2`): their format is the same, and they are read.
 * A foreign base, a non-string, an empty or wrong prefix gives `undefined`.
 */
export function formatGeneration(format: unknown, canonical: string): number | undefined {
  if (typeof format !== 'string') {
    return undefined;
  }
  const base = canonical.slice(0, canonical.lastIndexOf('/'));
  const slash = format.lastIndexOf('/');
  const tag = format.slice(0, slash);
  const generation = format.slice(slash + 1);
  if (slash < 0 || !/^[1-9][0-9]{0,5}$/.test(generation)) {
    return undefined;
  }
  const scoped =
    tag.endsWith(`-${base}`) &&
    /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(tag.slice(0, tag.length - base.length - 1));
  return tag === base || scoped ? Number(generation) : undefined;
}
