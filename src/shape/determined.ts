import type { Shape } from '../types/shape.type';

/**
 * The shape behaviour is fully described: it has no opaque node without
 * `semantics` (user functions, a custom `overwrite`, `refine`…). Only
 * such nodes can be considered identical by their record: a `default` around a `transform`
 * is identical by record in two copies, but the functions inside are not.
 */
export function determined(shape: Shape): boolean {
  switch (shape.kind) {
    case 'opaque':
      return (
        shape.semantics !== undefined &&
        determined(shape.upper) &&
        (shape.lower === undefined || determined(shape.lower))
      );
    case 'object':
      return (
        Object.values(shape.fields).every((field) => determined(field.shape)) &&
        (shape.rest === undefined || determined(shape.rest))
      );
    case 'record':
      return determined(shape.key) && determined(shape.value);
    case 'array':
      return determined(shape.element);
    case 'tuple':
      return shape.items.every(determined) && (shape.rest === undefined || determined(shape.rest));
    case 'union':
      return shape.options.every(determined);
    default:
      return true;
  }
}
