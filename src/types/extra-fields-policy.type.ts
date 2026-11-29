/**
 * Fields outside the shape on WRITE:
 *
 * - `refused`: `write()` rejects a payload with them (`defineContract`, the
 *   default): only what the shape describes goes on the wire;
 * - `kept`: `write()` passes them through (`unknownFields: 'keep'`): the side
 *   forwards what it received, and anything may end up on the wire;
 * - `unchecked`: nobody checks them (a contract taken from a TypeScript type:
 *   structural typing allows extra properties).
 */
export type ExtraFieldsPolicy = 'refused' | 'kept' | 'unchecked';
