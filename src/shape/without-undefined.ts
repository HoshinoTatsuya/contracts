import type { Shape } from '../types/shape.type';
import { canonicalShape } from './canonical-shape';

/**
 * A shape without `undefined`, for an object field where absence is expressed by the
 * `optional` flag, not by a variant: over JSON a field with the value `undefined` disappears.
 * For an opaque node `undefined` is removed from both bounds.
 */
export function withoutUndefined(shape: Shape): { readonly shape: Shape; readonly hadUndefined: boolean } {
  const canonical = canonicalShape(shape);
  if (canonical.kind === 'undefined') {
    return { shape: { kind: 'never' }, hadUndefined: true };
  }
  if (canonical.kind === 'opaque') {
    const upper = withoutUndefined(canonical.upper);
    const lower = canonical.lower === undefined ? undefined : withoutUndefined(canonical.lower).shape;
    return {
      shape: canonicalShape({
        ...canonical,
        upper: upper.shape,
        ...(lower === undefined ? {} : { lower }),
      }),
      hadUndefined: upper.hadUndefined,
    };
  }
  if (canonical.kind !== 'union' || !canonical.options.some((option) => option.kind === 'undefined')) {
    return { shape: canonical, hadUndefined: false };
  }
  return {
    shape: canonicalShape({
      kind: 'union',
      options: canonical.options.filter((option) => option.kind !== 'undefined'),
    }),
    hadUndefined: true,
  };
}
