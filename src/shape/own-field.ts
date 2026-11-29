import type { FieldShape } from '../types/field-shape.type';

/**
 * A shape field by name, OWN only. `fields[name]` and `name in fields`
 * see the prototype: a `constructor` or `toString` field would be found in a shape that
 * does not have it, with a false "compatible" or a `TypeError` in the middle of the comparison.
 */
export function ownField(fields: Readonly<Record<string, FieldShape>>, name: string): FieldShape | undefined {
  return Object.hasOwn(fields, name) ? fields[name] : undefined;
}
