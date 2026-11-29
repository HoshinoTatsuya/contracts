import { deepFreeze } from '../deep-freeze';

/** Finding codes. The strings are stable: known divergences (`known`) are addressed by them. */
export const FINDING_CODE = {
  /** The reader requires a field, the writer does not put it. */
  fieldRequiredMissing: 'field-required-missing',
  /** The reader requires a field, the writer may omit it. */
  fieldMayBeMissing: 'field-may-be-missing',
  /** The writer puts a field, a strict reader will reject the whole message. */
  fieldRejected: 'field-rejected',
  /** The writer puts a field, the reader does not know it and silently drops it. */
  fieldUnread: 'field-unread',
  /** The reader reads an optional field, the writer does not put it. */
  fieldUnsent: 'field-unsent',
  /** The writer may send arbitrary fields, a strict reader will reject them. */
  openToStrict: 'open-to-strict',
  /** The value kind is incompatible (string vs number, object vs array). */
  typeChanged: 'type-changed',
  /** The writer may send a string on the wire that the reader does not know. */
  wireValueUnknown: 'wire-value-unknown',
  /** A literal diverged. */
  literalChanged: 'literal-changed',
  /** The reader is stricter than the writer: length, pattern, range, integer. */
  constraintNarrowed: 'constraint-narrowed',
  /** A writer union variant is accepted by no reader variant. */
  unionOptionUnmatched: 'union-option-unmatched',
  /**
   * Compatibility is not proven: the shape does not express the semantics (`coerce`,
   * `preprocess`, `transform`, `refine`, a check after `trim`, `catch`,
   * an overlapping `xor`…) or the writer passes fields outside the shape that
   * the reader will check. Red until it is added to the known divergences with
   * a reason.
   */
  notProven: 'not-proven',
  /** The value does not survive JSON: `Date` (travels as a string), `bigint`, `undefined` in an array (travels as `null`). */
  jsonLossy: 'json-lossy',
  /** The tuple length diverged. */
  tupleLength: 'tuple-length',
  /** Mirror mode: the copies differ. */
  mirrorDifference: 'mirror-difference',
  /** A wire value (queue, key, route) diverged. */
  wireConstantChanged: 'wire-constant-changed',
  /** A wire value exists on the other side and disappeared here. */
  wireConstantMissing: 'wire-constant-missing',
  /** A wire value exists here, the other side does not know it. */
  wireConstantUnknown: 'wire-constant-unknown',
  /** A contract exists on one side and not on the other. */
  contractMissing: 'contract-missing',
  /** Neither side writes what the other reads. */
  rolesMismatch: 'roles-mismatch',
  /** Major versions diverged: the reader will reject every message. */
  majorMismatch: 'major-mismatch',
  /** The version field in the payload differs between the sides: the reader will not find the version. */
  versionFieldMismatch: 'version-field-mismatch',
  /** The shape changed, the version is the same: at runtime the change is indistinguishable. */
  versionNotBumped: 'version-not-bumped',
  /** The version went down relative to the previous snapshot. */
  versionDecreased: 'version-decreased',
  /** The reader does not accept the writer's example. */
  exampleRejected: 'example-rejected',
  /** A contract route has no handler: the call will get "no handler". */
  routeUnhandled: 'route-unhandled',
  /** A route has two handlers: the one that registered later will answer. */
  routeDuplicated: 'route-duplicated',
  /** A handler listens to a string that is not in the contract. */
  routeUndeclared: 'route-undeclared',
} as const;

deepFreeze(FINDING_CODE);
