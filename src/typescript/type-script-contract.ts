import { ContractDefinitionError } from '../errors/contract-definition.error';
import type { ContractRole } from '../types/contract-role.type';
import type { ContractSnapshot } from '../types/contract-snapshot.type';
import type { Shape } from '../types/shape.type';
import type { SnapshotSource } from '../types/snapshot-source.type';
import type { WireValue } from '../types/wire-value.type';
import { parseVersion } from '../version/parse-version';
import { createProgram } from './create-program';
import { shapeFromTypeScript } from './shape-from-type-script';
import { wireFromTypeScript } from './wire-from-type-script';

/**
 * A contract taken from TypeScript sources: a payload interface and dictionaries
 * of constants (queues, keys). For a side that keeps the contract as a copy of
 * the interface, not through `defineContract`, and for reading the OTHER side from its
 * sources (`exportTree` → `root`) until it publishes its own snapshot.
 *
 * The wire version does not travel by default (`versionField: null`): the interface
 * does not carry it; if the writer puts it itself, specify the field.
 */
export function typeScriptContract(input: {
  readonly name: string;
  readonly version: string;
  /** The file with the payload interface/alias. */
  readonly file: string;
  readonly type: string;
  /** Wire value dictionaries: a file and `export const`/`enum` names. */
  readonly wire?: { readonly file: string; readonly names: readonly string[] };
  readonly versionField?: string | null;
  readonly tsconfig?: string;
  /** A compiler package instead of `typescript` (see `createProgram`). */
  readonly compiler?: string;
  readonly examples?: readonly unknown[];
}): SnapshotSource {
  if (parseVersion(input.version) === null) {
    throw new ContractDefinitionError(
      input.name,
      '',
      `version is not parsed: ${JSON.stringify(input.version)}`,
    );
  }
  const files = input.wire === undefined ? [input.file] : [input.file, input.wire.file];
  // One program for the shape and the values; in TS 7 it is a compiler process, released right after parsing.
  const program = createProgram(files, {
    ...(input.tsconfig === undefined ? {} : { tsconfig: input.tsconfig }),
    ...(input.compiler === undefined ? {} : { compiler: input.compiler }),
  });
  let shape: Shape;
  let wire: Record<string, WireValue>;
  try {
    shape = shapeFromTypeScript({ file: input.file, type: input.type, program });
    wire =
      input.wire === undefined
        ? {}
        : wireFromTypeScript({ file: input.wire.file, names: input.wire.names, program });
  } finally {
    program.dispose();
  }
  return {
    name: input.name,
    snapshot: (role: ContractRole): ContractSnapshot => ({
      role,
      version: input.version,
      versionField: input.versionField ?? null,
      // A side on a TypeScript type does not check the payload: it does not substitute a version without a field, it does not reject extra fields.
      legacyVersion: null,
      extraFields: 'unchecked',
      shape,
      wire,
      examples: input.examples ?? [],
    }),
  };
}
