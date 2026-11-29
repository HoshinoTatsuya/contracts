import type { ContractObserver } from './contract-observer.type';

/** A contract description for `defineContract`. */
export interface ContractDefinition<S, W> {
  /** The contract name: the key in the snapshot, the sides are compared by it. */
  readonly name: string;
  /** `MAJOR.MINOR[.PATCH]`. The major is the reader rejection boundary. */
  readonly version: string;
  /** A Zod 4 schema of the payload shape (without the version field). */
  readonly schema: S;
  /**
   * Wire values: a queue name, Redis keys (as a string or as a builder
   * `(id) => \`…${id}\``), routes, ceilings. They go into the snapshot and are compared with
   * the other side.
   */
  readonly wire?: W;
  /** The version field in the payload; `null` means the version does not travel (default `contractVersion`). */
  readonly versionField?: string | null;
  /**
   * Unknown fields when reading: `strip` drops them (the default), `keep`
   * keeps them in the result (a service that forwards or stores the payload
   * does not lose the new writer's fields). Either way they are reported by
   * `observer.unknownFields`. With `strip` the writer may not put a field outside
   * the contract.
   */
  readonly unknownFields?: 'strip' | 'keep';
  /**
   * The version to assume for a payload without a version field, for writers whose
   * rollout happened before the version was introduced. Not set: such a payload is rejected.
   */
  readonly legacyVersion?: string;
  /** Payload examples (without the version field): checked by the schema at declaration and go into the snapshot. */
  readonly examples?: readonly unknown[];
  readonly observer?: ContractObserver;
}
