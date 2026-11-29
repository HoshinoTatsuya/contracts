import type { Shape } from './shape.type';

/**
 * An object field in the snapshot: the value shape and whether the field may be absent on
 * the wire. `optional` means the schema accepts the absence of the field (this is how the
 * reader understands it). `undefinedAccepted` means the schema rejects absence but accepts an explicit
 * `undefined` (`z.unknown()` with zod 4.4): a writer with such a schema
 * may put `undefined`, and over JSON the field disappears: for the writer the field
 * is optional, for the reader it is required.
 */
export interface FieldShape {
  readonly optional: boolean;
  readonly undefinedAccepted?: true;
  readonly shape: Shape;
}
