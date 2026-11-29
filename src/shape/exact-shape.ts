import type { Shape } from '../types/shape.type';

/**
 * A node that changes only the parse OUTPUT and accepts exactly the same as
 * `shape` (`default`, `trim`, `toLowerCase`): the acceptance comparison by it is exact
 * (without "not proven"), and the mirror sees that the copies understand the value
 * differently. `semantics` is a description of the behaviour without user functions; without
 * it (a default function, a custom `overwrite`) a match of the copies does not
 * prove the same output.
 */
export function exactShape(reason: string, shape: Shape, semantics?: string): Shape {
  return {
    kind: 'opaque',
    reason,
    upper: shape,
    exact: true,
    ...(semantics === undefined ? {} : { semantics }),
  };
}
