import { CONTRACT_FORMAT } from '../constants/contract-format.constant';
import { ContractDefinitionError } from '../errors/contract-definition.error';
import { ContractPayloadError } from '../errors/contract-payload.error';
import { ContractVersionError } from '../errors/contract-version.error';
import { canonicalShape } from '../shape/canonical-shape';
import type { ContractDefinition } from '../types/contract-definition.type';
import type { ContractRole } from '../types/contract-role.type';
import type { ContractSnapshot } from '../types/contract-snapshot.type';
import type { ParsedVersion } from '../types/parsed-version.type';
import type { PayloadIssue } from '../types/payload-issue.type';
import type { ReadResult } from '../types/read-result.type';
import type { Shape } from '../types/shape.type';
import type { WireValue } from '../types/wire-value.type';
import type { ZodLike } from '../types/zod-like.type';
import { compareVersions } from '../version/compare-versions';
import { parseVersion } from '../version/parse-version';
import { wireFromValues } from '../wire/wire-from-values';
import { shapeFromZod } from '../zod/shape-from-zod';
import { describeThrown } from './describe-thrown';
import { fieldsOutsideShape } from './fields-outside-shape';
import { findUnknownFields } from './find-unknown-fields';
import { isPlainObject } from './is-plain-object';
import { mergeOutsideFields } from './merge-outside-fields';
import { notifyObserver } from './notify-observer';
import { survivesJson } from './survives-json';
import { validateStandard } from './validate-standard';

/**
 * A contract at runtime: writing with a version in the payload, tolerant reading with a rejection
 * on a foreign major, and a shape snapshot for comparison with the other side.
 *
 * The shape and the wire values are taken at declaration: a schema that cannot be
 * taken unambiguously is a rejection right away, not in the gate a week later.
 */
export class Contract<Output, Input, Wire> {
  public readonly name: string;
  public readonly version: string;
  public readonly versionField: string | null;
  public readonly wire: Wire;
  public readonly shape: Shape;
  public readonly wireValues: Readonly<Record<string, WireValue>>;
  public readonly examples: readonly unknown[];
  private readonly parsed: ParsedVersion;
  private readonly legacy: string | undefined;
  private readonly schema: ZodLike;
  private readonly definition: ContractDefinition<ZodLike, Wire>;

  public constructor(definition: ContractDefinition<ZodLike, Wire>) {
    const name = definition.name;
    if (typeof name !== 'string' || name.trim() === '') {
      throw new ContractDefinitionError('contract', '', 'the contract name is empty');
    }
    const parsed = parseVersion(definition.version);
    if (parsed === null) {
      throw new ContractDefinitionError(
        name,
        '',
        `version is not parsed: ${JSON.stringify(definition.version)} (expected MAJOR.MINOR[.PATCH])`,
      );
    }
    if (definition.legacyVersion !== undefined) {
      const legacy = parseVersion(definition.legacyVersion);
      if (legacy === null || legacy.major !== parsed.major) {
        throw new ContractDefinitionError(
          name,
          '',
          `legacyVersion ${JSON.stringify(definition.legacyVersion)} is not a version of the same major as ${definition.version}`,
        );
      }
    }
    this.definition = definition;
    this.name = name;
    this.version = definition.version;
    this.parsed = parsed;
    this.legacy = definition.legacyVersion;
    this.schema = definition.schema;
    this.versionField =
      definition.versionField === undefined ? CONTRACT_FORMAT.VERSION_FIELD : definition.versionField;
    this.shape = canonicalShape(shapeFromZod(definition.schema, name));
    if (this.versionField !== null) {
      // An object `refine` and the like is an opaque node; the version field goes into its object.
      const bare = (shape: Shape): Shape => (shape.kind === 'opaque' ? shape.upper : shape);
      const root = bare(this.shape);
      const objects = (root.kind === 'union' ? root.options : [root]).map(bare);
      if (objects.some((shape) => shape.kind !== 'object')) {
        throw new ContractDefinitionError(
          name,
          '',
          'the version field travels in the payload, but the schema root is not an object',
        );
      }
      if (
        objects.some(
          (shape) =>
            shape.kind === 'object' &&
            this.versionField !== null &&
            Object.hasOwn(shape.fields, this.versionField),
        )
      ) {
        throw new ContractDefinitionError(
          name,
          this.versionField,
          'the schema itself declares the version field',
        );
      }
    }
    this.wire = definition.wire as Wire;
    this.wireValues = wireFromValues(definition.wire, name);
    const examples = definition.examples ?? [];
    examples.forEach((example, index) => {
      // An example must survive JSON without losses AND be what write() would put on the wire.
      if (!survivesJson(example)) {
        throw new ContractDefinitionError(
          name,
          `examples[${index}]`,
          'the example does not survive JSON without losses',
        );
      }
      const issues = this.wireOf(example).issues;
      if (issues.length > 0) {
        throw new ContractDefinitionError(
          name,
          `examples[${index}]`,
          `the example does not pass the schema: ${issues.map((issue) => `${issue.path || '(root)'}: ${issue.message}`).join('; ')}`,
        );
      }
    });
    this.examples = examples;
  }

  /**
   * The payload for the wire: the INPUT checked by the schema (not the output of `transform`, without
   * substituted `default`s) in the form in which it goes over JSON (a copy
   * after `JSON.stringify`/`JSON.parse`: a class instance gives its own
   * fields, `toJSON` gives its result), plus the version field: exactly what
   * the snapshot describes. The copy must pass the same schema. The writer may not
   * put a field that the contract shape does not declare (except
   * `unknownFields: 'keep'`, which the snapshot marks with `extraFields: 'kept'`): that is exactly
   * how the copies drift apart, by putting what nobody declared. If it could not be
   * proven that there is nothing extra, that is a rejection too.
   */
  public write(data: Input): Input & Record<string, unknown> {
    const { wire, issues, cause } = this.wireOf(data);
    if (issues.length > 0) {
      throw new ContractPayloadError(this.name, issues, cause === undefined ? {} : { cause: cause.error });
    }
    if (this.versionField === null) {
      return wire as Input & Record<string, unknown>;
    }
    return { ...(wire as Record<string, unknown>), [this.versionField]: this.version } as Input &
      Record<string, unknown>;
  }

  /**
   * Tolerant reading: unknown fields do not break parsing (they are dropped or
   * kept by `unknownFields`, the observer reports them), a missing
   * required field and a wrong type are a `ContractPayloadError` with paths, a foreign
   * major is a `ContractVersionError`.
   */
  public read(payload: unknown): ReadResult<Output> {
    let version = this.version;
    let body: unknown = payload;
    if (this.versionField !== null) {
      if (!isPlainObject(payload)) {
        throw new ContractPayloadError(this.name, [
          { path: '', message: `expected an object, got ${payload === null ? 'null' : typeof payload}` },
        ]);
      }
      const { [this.versionField]: received, ...rest } = payload;
      body = rest;
      if (received === undefined) {
        if (this.legacy === undefined) {
          throw new ContractVersionError(this.name, 'missing', undefined, this.version);
        }
        version = this.legacy;
        notifyObserver(this.definition.observer?.legacyPayload, {
          contract: this.name,
          assumedVersion: this.legacy,
        });
      } else {
        const parsed = parseVersion(received);
        if (parsed === null) {
          throw new ContractVersionError(this.name, 'malformed', received, this.version);
        }
        if (parsed.major !== this.parsed.major) {
          throw new ContractVersionError(this.name, 'foreign-major', received, this.version);
        }
        version = received as string;
        if (compareVersions(parsed, this.parsed) > 0) {
          notifyObserver(this.definition.observer?.newerVersion, {
            contract: this.name,
            version,
            readerVersion: this.version,
          });
        }
      }
    }
    const parsed = this.validate(body);
    if (parsed.issues.length > 0) {
      throw new ContractPayloadError(
        this.name,
        parsed.issues,
        parsed.cause === undefined ? {} : { cause: parsed.cause.error },
      );
    }
    const value = parsed.value;
    // Unknown is what the shape does not declare; where the shape says nothing about fields, comparison with the parse output.
    const shaped = fieldsOutsideShape(body, this.shape, { collapse: true });
    const found =
      shaped.undetermined.length === 0
        ? shaped.outside
        : [...new Set([...shaped.outside, ...findUnknownFields(body, value, { collapse: true })])];
    const unknownFields = found.slice(0, CONTRACT_FORMAT.MAX_UNKNOWN_PATHS);
    const omittedUnknownFields = found.length - unknownFields.length;
    if (unknownFields.length > 0) {
      notifyObserver(this.definition.observer?.unknownFields, {
        contract: this.name,
        version,
        paths: unknownFields,
        omitted: omittedUnknownFields,
      });
    }
    const data = (
      this.definition.unknownFields === 'keep'
        ? mergeOutsideFields(value, body, this.shape, this.name)
        : value
    ) as Output;
    return { data, version, unknownFields, omittedUnknownFields };
  }

  /** The contract record for the snapshot of a side with the given role. */
  public snapshot(role: ContractRole): ContractSnapshot {
    return {
      role,
      version: this.version,
      versionField: this.versionField,
      legacyVersion: this.legacy ?? null,
      extraFields: this.definition.unknownFields === 'keep' ? 'kept' : 'refused',
      shape: this.shape,
      wire: this.wireValues,
      examples: this.examples,
    };
  }

  /**
   * What goes on the wire: the checked input → a JSON copy → the same schema → fields
   * outside the shape. Every rejection is an issue with a path; a schema exception goes to `cause`.
   */
  private wireOf(data: unknown): {
    readonly wire: unknown;
    readonly issues: readonly PayloadIssue[];
    readonly cause?: { readonly error: unknown };
  } {
    const checked = this.validate(data);
    if (checked.issues.length > 0) {
      return {
        wire: undefined,
        issues: checked.issues,
        ...(checked.cause === undefined ? {} : { cause: checked.cause }),
      };
    }
    let wire: unknown;
    try {
      const text = JSON.stringify(data);
      wire = text === undefined ? undefined : (JSON.parse(text) as unknown);
    } catch (error) {
      return {
        wire: undefined,
        issues: [{ path: '', message: `the payload is not carried by JSON: ${describeThrown(error)}` }],
        cause: { error },
      };
    }
    const onWire = this.validate(wire);
    if (onWire.issues.length > 0) {
      return {
        wire: undefined,
        issues: onWire.issues.map((issue) => ({
          path: issue.path,
          message: `after JSON (what goes on the wire) the schema rejects: ${issue.message}`,
        })),
        ...(onWire.cause === undefined ? {} : { cause: onWire.cause }),
      };
    }
    if (this.definition.unknownFields === 'keep') {
      return { wire, issues: [] };
    }
    const outsideMessage = 'a field outside the contract: the writer may not put it';
    const { outside, undetermined } = fieldsOutsideShape(wire, this.shape);
    if (outside.length > 0) {
      return { wire: undefined, issues: outside.map((path) => ({ path, message: outsideMessage })) };
    }
    if (undetermined.length === 0) {
      return { wire, issues: [] };
    }
    // The shape says nothing about fields (preprocess, coerce, transform without an input shape): comparison with the parse output.
    const unaligned: string[] = [];
    const lost = findUnknownFields(wire, onWire.value, { unaligned: (path) => unaligned.push(path) });
    const issues: PayloadIssue[] = [
      ...lost.map((path) => ({ path, message: outsideMessage })),
      ...unaligned.map((path) => ({
        path,
        message:
          "it is not proven that there are no fields outside the contract here: the shape (preprocess, coerce, transform) says nothing about fields, and the parse output cannot be matched with the input; fields outside the shape are legitimate with unknownFields: 'keep'",
      })),
    ];
    return issues.length > 0 ? { wire: undefined, issues } : { wire, issues: [] };
  }

  /**
   * A synchronous parse by the schema. A schema exception on this value is an issue
   * (`ContractPayloadError` with the exception in `cause`), an asynchronous schema is
   * a `ContractDefinitionError`; a rejected parse Promise never
   * stays without a handler (otherwise the process crashed even though the error was caught).
   */
  private validate(value: unknown): {
    readonly value: unknown;
    readonly issues: readonly PayloadIssue[];
    readonly cause?: { readonly error: unknown };
  } {
    const outcome = validateStandard(this.schema, value);
    switch (outcome.kind) {
      case 'async':
        throw new ContractDefinitionError(
          this.name,
          '',
          'an asynchronous schema (async refine/transform): contract parsing is synchronous',
        );
      case 'threw':
        return {
          value: undefined,
          issues: [{ path: '', message: `the schema threw an exception: ${describeThrown(outcome.error)}` }],
          cause: { error: outcome.error },
        };
      case 'issues':
        return { value: undefined, issues: outcome.issues };
      case 'value':
        return { value: outcome.value, issues: [] };
    }
  }
}
