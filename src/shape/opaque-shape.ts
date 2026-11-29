import type { Shape } from '../types/shape.type';

/**
 * An opaque node: `upper` is a superset of what is accepted, `lower` is
 * a subset that is surely accepted (absent means surely nothing). Nested
 * opaque nodes collapse: for a bound its own bound is taken, the reasons
 * are listed separated by "; ".
 */
export function opaqueShape(reason: string, upper: Shape, lower?: Shape): Shape {
  const reasons = [reason];
  let top = upper;
  if (top.kind === 'opaque') {
    reasons.push(top.reason);
    top = top.upper;
  }
  let bottom = lower;
  if (bottom !== undefined && bottom.kind === 'opaque') {
    bottom = bottom.lower;
  }
  return {
    kind: 'opaque',
    reason: [...new Set(reasons)].join('; '),
    upper: top,
    ...(bottom === undefined ? {} : { lower: bottom }),
  };
}
