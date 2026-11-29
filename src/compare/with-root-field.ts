import { ownField } from '../shape/own-field';
import { setOwn } from '../shape/set-own';
import type { FieldShape } from '../types/field-shape.type';
import type { Shape } from '../types/shape.type';

/**
 * A shape with a field added to the root object (to every variant of a root
 * union, to both bounds of an opaque node). This is how the version field becomes
 * part of the comparison: the writer puts it into the payload, the reader strips its own before
 * parsing. An object that already declares this name does not change: its
 * own declaration decides. A root that is not an object leaves the shape as is.
 */
export function withRootField(shape: Shape, name: string, field: FieldShape): Shape {
  switch (shape.kind) {
    case 'object': {
      if (ownField(shape.fields, name) !== undefined) {
        return shape;
      }
      const fields: Record<string, FieldShape> = { ...shape.fields };
      setOwn(fields, name, field);
      return { ...shape, fields };
    }
    case 'union':
      return { kind: 'union', options: shape.options.map((option) => withRootField(option, name, field)) };
    case 'opaque':
      return {
        ...shape,
        upper: withRootField(shape.upper, name, field),
        ...(shape.lower === undefined ? {} : { lower: withRootField(shape.lower, name, field) }),
      };
    default:
      return shape;
  }
}
