import type { ShapeOf } from '../types/shape-of.type';
import { withoutUndefined } from './without-undefined';

/**
 * How many members a tuple requires: taken from the schema behaviour (`minItems`) or,
 * if it is absent, all except the trailing members that accept `undefined`
 * (`[string, number?]` means from one).
 */
export function tupleMinimum(shape: ShapeOf<'tuple'>): number {
  if (shape.minItems !== undefined) {
    return shape.minItems;
  }
  let minimum = shape.items.length;
  while (minimum > 0 && withoutUndefined(shape.items[minimum - 1] as never).hadUndefined) {
    minimum -= 1;
  }
  return minimum;
}
