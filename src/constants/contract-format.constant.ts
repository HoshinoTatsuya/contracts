import { deepFreeze } from '../deep-freeze';

export const CONTRACT_FORMAT = {
  /**
   * The snapshot `format` field: another format is a parse rejection, not "an empty snapshot".
   * Format /1 (before 0.2.0) did not tell `z.unknown()` from lost semantics
   * (`coerce`, `transform`…) and did not carry the writer policy, so it is not read.
   * Snapshots before 0.4.0 carry a tag with a namespace prefix
   * (`<scope>-contracts-snapshot/2`): it is the same format, it is read.
   */
  SNAPSHOT: 'contracts-snapshot/2',
  /** The `format` field of a deployed revision record (the former prefixed tag is read too). */
  DEPLOYED: 'contracts-deployed/1',
  /** The snapshot file name when the source is a directory. */
  SNAPSHOT_FILE: 'contracts.snapshot.json',
  /** The default version field in the payload. */
  VERSION_FIELD: 'contractVersion',
  /** The environment variable by which the gate rewrites the committed snapshot. */
  UPDATE_ENV: 'CONTRACTS_UPDATE',
  /**
   * The nesting ceiling of shape comparison. A real shape is shallow (tens of
   * levels); deeper means a loop in the comparison or a shape nobody writes by hand, and
   * it is a `ShapeComparisonError` rejection, not a stack overflow.
   */
  MAX_COMPARE_DEPTH: 256,
  /**
   * The nesting ceiling when taking a shape (a Zod schema, a TypeScript type) and when
   * the runtime walks a payload: exactly this many levels are allowed (the root is
   * the first). Deeper is a rejection with a path
   * (`ContractDefinitionError` / `ContractPayloadError`), not
   * `RangeError: Maximum call stack size exceeded`.
   */
  MAX_SHAPE_DEPTH: 256,
  /**
   * The ceiling of the number of unknown field paths in an observer event and in
   * `ReadResult.unknownFields`: array indexes collapse into `[]`, repeats
   * are removed, the rest is counted in `omittedUnknownFields`. Otherwise 200 thousand
   * elements with an extra field are 200 thousand paths in a metric label.
   */
  MAX_UNKNOWN_PATHS: 100,
} as const;

deepFreeze(CONTRACT_FORMAT);
