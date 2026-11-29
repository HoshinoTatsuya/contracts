import type { Shape } from './shape.type';

/** The `Shape` member of the given kind: `ShapeOf<'object'>`. */
export type ShapeOf<K extends Shape['kind']> = Extract<Shape, { readonly kind: K }>;
