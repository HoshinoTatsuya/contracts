import type { ContractRole } from './contract-role.type';
import type { ExtraFieldsPolicy } from './extra-fields-policy.type';
import type { Shape } from './shape.type';
import type { WireValue } from './wire-value.type';

/** One contract in a side's snapshot. */
export interface ContractSnapshot {
  readonly role: ContractRole;
  /** `MAJOR.MINOR[.PATCH]`: the major is the boundary across which the reader rejects. */
  readonly version: string;
  /** The version field in the payload; `null` means the version does not travel on the wire (a contract taken from TypeScript). */
  readonly versionField: string | null;
  /** The version the reader assumes for a payload without a version field; `null` means such a payload is rejected. */
  readonly legacyVersion: string | null;
  /** What the writer side does with fields outside the shape: rejects them on write or passes them to the wire. */
  readonly extraFields: ExtraFieldsPolicy;
  readonly shape: Shape;
  /** Wire values by path (`queue`, `keys.lock`). */
  readonly wire: Readonly<Record<string, WireValue>>;
  /** Writer payload examples: the reader must accept them. */
  readonly examples: readonly unknown[];
}
