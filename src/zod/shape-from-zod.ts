import { CONTRACT_FORMAT } from '../constants/contract-format.constant';
import { ContractDefinitionError } from '../errors/contract-definition.error';
import { describeThrown } from '../runtime/describe-thrown';
import { validateStandard } from '../runtime/validate-standard';
import { canonicalShape } from '../shape/canonical-shape';
import { determined } from '../shape/determined';
import { exactShape } from '../shape/exact-shape';
import { isMultiple } from '../shape/is-multiple';
import { opaqueShape } from '../shape/opaque-shape';
import { optionsDisjoint } from '../shape/options-disjoint';
import { patternLiteral } from '../shape/pattern-literal';
import { setOwn } from '../shape/set-own';
import { shapeKey } from '../shape/shape-key';
import { stableJson } from '../shape/stable-json';
import { withoutUndefined } from '../shape/without-undefined';
import type { FieldShape } from '../types/field-shape.type';
import type { Shape } from '../types/shape.type';
import type { ShapeOf } from '../types/shape-of.type';
import type { ZodDef as Def } from '../types/zod-def.type';
import { formatDescriptor } from './format-descriptor';

/**
 * The wire shape from a Zod 4 schema: a walk over `_zod.def`, without importing zod.
 *
 * The INPUT is described. What the shape does not express turns neither into "anything"
 * nor into a silent skip, but becomes `opaque` with bounds:
 *
 * - `coerce` accepts anything; surely: values of its own type within its own
 *   constraints (on them the coercion is the identity);
 * - `catch` accepts anything, but a value outside the inner schema is silently
 *   replaced by the fallback; surely "understood the same way": the inner schema;
 * - `preprocess`, `transform`, the output of `pipe` after a transformation, codecs
 *   (`stringbool`), `refine`/`superRefine`, a check after `trim`/
 *   `toLowerCase`, a format function, `xor` with overlapping variants,
 *   `looseRecord`, an intersection of objects with `catchall`: an upper bound,
 *   surely: nothing;
 * - `pipe` without transformations between simple types: the constraints add up.
 *
 * Whether a field is required follows the installed zod IN PRACTICE: an object is parsed
 * empty, and a field without an issue at its path is optional. Internal flags
 * (`optin`) change from minor to minor, so does the behaviour, and the snapshot must
 * describe the behaviour. A `record` with a finite key set (`z.enum`) is
 * an object: zod 4 requires every key and rejects foreign ones.
 *
 * A kind without a wire shape (a function, a promise, Map, Set, symbol, NaN, `custom`),
 * recursion through `lazy` and nesting deeper than `CONTRACT_FORMAT.MAX_SHAPE_DEPTH`
 * are a `ContractDefinitionError` rejection with a path.
 */
export function shapeFromZod(schema: unknown, contract = 'contract'): Shape {
  const active = new Set<unknown>();
  let depth = 0;

  const defOf = (node: unknown, path: string): Def => {
    const def = (node as { _zod?: { def?: Def } } | null)?._zod?.def;
    if (typeof def !== 'object' || def === null || typeof def.type !== 'string') {
      throw new ContractDefinitionError(
        contract,
        path,
        'not a Zod 4 schema: no `_zod.def` (zod 3 is not supported)',
      );
    }
    return def;
  };

  const fail = (path: string, detail: string): never => {
    throw new ContractDefinitionError(contract, path, detail);
  };

  /** An instance of the check from its description, to learn how the format differs from its default. */
  const owners = new WeakMap<Def, unknown>();
  const checksOf = (def: Def, node?: unknown): Def[] => {
    if (typeof def.check === 'string' && node !== undefined) {
      owners.set(def, node);
    }
    const own = typeof def.check === 'string' ? [def] : [];
    const listed = Array.isArray(def.checks)
      ? (def.checks as unknown[]).map((check) => {
          const inner = (check as { _zod: { def: Def } })._zod.def;
          owners.set(inner, check);
          return inner;
        })
      : [];
    return [...own, ...listed].filter((check) => check !== undefined);
  };

  /** The reason why the check is not part of the shape. */
  const foreign = (check: Def): string => {
    if (check.check === 'custom') {
      return 'refine';
    }
    return `check "${String(check.check)}"`;
  };

  const withReasons = (shape: Shape, reasons: readonly string[]): Shape =>
    reasons.length === 0 ? shape : opaqueShape([...new Set(reasons)].join('; '), shape);

  /**
   * A check's own `when` condition: the check does not always apply, so
   * it goes only into "surely accepted", not into the acceptance bound. The zod default
   * of length checks ("the value has a length") is not considered a condition.
   */
  const conditional = (check: Def): boolean => {
    if (typeof check.when !== 'function') {
      return false;
    }
    const text = Function.prototype.toString.call(check.when).replace(/\s+/g, ' ').trim();
    return !/^\(?payload\)? => \{ const val = payload\.value; return !util\.nullish\(val\) && val\.length !== undefined;? \}$/.test(
      text,
    );
  };

  /** A built-in zod normalization by the text of its function; a custom `overwrite(fn)` is `undefined`. */
  const overwriteName = (check: Def): string | undefined => {
    if (typeof check.tx !== 'function') {
      return undefined;
    }
    const text = Function.prototype.toString.call(check.tx).replace(/\s+/g, ' ').trim();
    const match = /^\(?input\)? => input\.(trim|toLowerCase|toUpperCase)\(\)$/.exec(text);
    return match?.[1];
  };

  /** The zod version of the node (`_zod.version`), for formats that zod checks with a function. */
  const versionOf = (node: unknown): string | undefined => {
    const version = (
      node as { _zod?: { version?: { major?: unknown; minor?: unknown; patch?: unknown } } } | null
    )?._zod?.version;
    return version === undefined
      ? undefined
      : `${String(version.major)}.${String(version.minor)}.${String(version.patch)}`;
  };

  /**
   * How a string length check counts length, by the BEHAVIOUR of the check itself:
   * zod before 4.6 counts UTF-16 units (`'😀'.length === 2`), since 4.6 code
   * points. `true` means code points; `undefined` means it could not be learned.
   * A bound at which the unit does not matter (`min(1)`, `max(0)`) gives `false`.
   */
  const lengthInCodePoints = (check: Def): boolean | undefined => {
    const owner = owners.get(check) as { _zod?: { check?: unknown } } | undefined;
    const run = owner?._zod?.check;
    const bound = Number(check.minimum ?? check.maximum ?? check.length);
    const minimum = check.check === 'min_length';
    if (!Number.isFinite(bound) || (minimum ? bound < 2 : bound < 1)) {
      return false;
    }
    if (typeof run !== 'function') {
      return undefined;
    }
    const payload = {
      value: '\u{1F600}'.repeat(minimum ? Math.ceil(bound / 2) : bound),
      issues: [] as unknown[],
    };
    try {
      (run as (payload: unknown) => void).call(owner?._zod, payload);
    } catch {
      return undefined;
    }
    const accepted = payload.issues.length === 0;
    // min: UTF-16 units accept, code points do not; max and length the other way round.
    return minimum ? !accepted : accepted;
  };

  /** A string from a list of checks without normalization: length bounds (with the unit), patterns, formats. */
  const stringOf = (checks: readonly Def[], version: string | undefined): Shape => {
    let minLength: number | undefined;
    let maxLength: number | undefined;
    let codePoints = false;
    const patterns: string[] = [];
    const formats: string[] = [];
    const reasons: string[] = [];
    const unit = (check: Def): void => {
      const measured = lengthInCodePoints(check);
      if (measured === undefined) {
        reasons.push('the string length unit is not determined');
      } else if (measured) {
        codePoints = true;
      }
    };
    for (const check of checks) {
      switch (check.check) {
        case 'min_length':
          unit(check);
          minLength = Math.max(minLength ?? 0, Number(check.minimum));
          break;
        case 'max_length':
          unit(check);
          maxLength = Math.min(maxLength ?? Number.POSITIVE_INFINITY, Number(check.maximum));
          break;
        case 'length_equals':
          unit(check);
          minLength = Math.max(minLength ?? 0, Number(check.length));
          maxLength = Math.min(maxLength ?? Number.POSITIVE_INFINITY, Number(check.length));
          break;
        case 'string_format': {
          if (check.format === 'regex' && check.pattern instanceof RegExp) {
            patterns.push(patternLiteral(check.pattern.source, check.pattern.flags));
            break;
          }
          const descriptor = formatDescriptor(check, owners.get(check), version);
          formats.push(descriptor.format);
          if (descriptor.opaque) {
            reasons.push(`format "${String(check.format)}" is checked by a function`);
          }
          break;
        }
        default:
          reasons.push(foreign(check));
          break;
      }
    }
    return withReasons(
      {
        kind: 'string',
        ...(minLength === undefined ? {} : { minLength }),
        ...(maxLength === undefined ? {} : { maxLength }),
        patterns,
        formats,
        ...(codePoints && (minLength !== undefined || maxLength !== undefined)
          ? { codePoints: true as const }
          : {}),
      },
      reasons,
    );
  };

  /** Checks with a `when` condition go only into "surely accepted": the acceptance bound is without them. */
  const withConditions = (checks: readonly Def[], build: (checks: readonly Def[]) => Shape): Shape => {
    const unconditional = checks.filter((check) => !conditional(check));
    if (unconditional.length === checks.length) {
      return build(checks);
    }
    const full = canonicalShape(build(checks));
    return opaqueShape(
      'a check with a when condition: it does not always apply',
      build(unconditional),
      full.kind === 'opaque' ? undefined : full,
    );
  };

  /**
   * String length AFTER `trim` as a pattern on the input: `trim().min(1)` accepts
   * exactly the strings with a non-whitespace character. The whitespace characters `\s` are the same ones that
   * `String.prototype.trim` strips; the `u` flag means length in code points.
   */
  const trimmedLength = (check: Def): string[] | undefined => {
    const measured = lengthInCodePoints(check);
    if (measured === undefined) {
      return undefined;
    }
    const flags = measured ? 'u' : '';
    const atLeast = (n: number): string[] =>
      n <= 0 ? [] : [patternLiteral(n === 1 ? '\\S' : `^\\s*\\S[\\s\\S]{${n - 2},}\\S\\s*$`, flags)];
    const atMost = (n: number): string[] => [
      patternLiteral(
        n <= 0 ? '^\\s*$' : n === 1 ? '^\\s*\\S?\\s*$' : `^\\s*(?:\\S(?:[\\s\\S]{0,${n - 2}}\\S)?)?\\s*$`,
        flags,
      ),
    ];
    switch (check.check) {
      case 'min_length':
        return atLeast(Number(check.minimum));
      case 'max_length':
        return atMost(Number(check.maximum));
      case 'length_equals':
        return [...atLeast(Number(check.length)), ...atMost(Number(check.length))];
      default:
        return undefined;
    }
  };

  const stringShape = (node: unknown, def: Def): Shape => {
    const all = checksOf(def, node);
    const version = versionOf(node);
    const first = all.findIndex((check) => check.check === 'overwrite');
    const before = first < 0 ? all : all.slice(0, first);
    const input = withConditions(before, (checks) => stringOf(checks, version));
    if (first < 0) {
      return input;
    }
    // Normalization (trim, toLowerCase…) and the checks after it see the result, not the input.
    const after = all.slice(first);
    const names: string[] = [];
    const steps: string[] = [];
    let determined = canonicalShape(input).kind !== 'opaque';
    const post: Def[] = [];
    for (const check of after) {
      if (check.check === 'overwrite') {
        const name = overwriteName(check);
        determined &&= name !== undefined;
        names.push(name ?? 'overwrite');
        steps.push(name ?? 'overwrite(function)');
      } else {
        const alone = canonicalShape(stringOf([check], version));
        determined &&= !conditional(check) && alone.kind !== 'opaque';
        post.push(check);
        steps.push(shapeKey(alone));
      }
    }
    const semantics = determined ? `after ${JSON.stringify(steps)}` : undefined;
    const reason = [...new Set(names)].join(', ');
    if (post.length === 0) {
      // Normalization rejects nothing: acceptance is unchanged, only the output changes.
      return exactShape(reason, input, semantics);
    }
    const lengthsAfterTrim =
      determined &&
      names.length === 1 &&
      names[0] === 'trim' &&
      after[0]?.check === 'overwrite' &&
      post.every(
        (check) =>
          check.check === 'min_length' || check.check === 'max_length' || check.check === 'length_equals',
      );
    const exactInput = canonicalShape(input);
    if (lengthsAfterTrim && exactInput.kind === 'string') {
      const patterns = post.map(trimmedLength);
      if (patterns.every((pattern) => pattern !== undefined)) {
        return exactShape(
          reason,
          { ...exactInput, patterns: [...(exactInput.patterns ?? []), ...(patterns as string[][]).flat()] },
          semantics,
        );
      }
    }
    if (exactInput.kind === 'opaque') {
      return opaqueShape(`check after ${reason}`, input);
    }
    return {
      kind: 'opaque',
      reason: `check after ${reason}`,
      upper: input,
      ...(semantics === undefined ? {} : { semantics }),
    };
  };

  /** A number from a list of checks without normalization. */
  const numberOf = (checks: readonly Def[]): Shape => {
    const shape: {
      kind: 'number';
      integer?: true;
      minimum?: number;
      exclusiveMinimum?: number;
      maximum?: number;
      exclusiveMaximum?: number;
      multipleOf?: number;
    } = { kind: 'number' };
    const reasons: string[] = [];
    const lower = (value: number, inclusive: boolean): void => {
      if (inclusive) {
        shape.minimum = Math.max(shape.minimum ?? Number.NEGATIVE_INFINITY, value);
      } else {
        shape.exclusiveMinimum = Math.max(shape.exclusiveMinimum ?? Number.NEGATIVE_INFINITY, value);
      }
    };
    const upper = (value: number, inclusive: boolean): void => {
      if (inclusive) {
        shape.maximum = Math.min(shape.maximum ?? Number.POSITIVE_INFINITY, value);
      } else {
        shape.exclusiveMaximum = Math.min(shape.exclusiveMaximum ?? Number.POSITIVE_INFINITY, value);
      }
    };
    for (const check of checks) {
      switch (check.check) {
        case 'greater_than':
          lower(Number(check.value), check.inclusive === true);
          break;
        case 'less_than':
          upper(Number(check.value), check.inclusive === true);
          break;
        case 'multiple_of': {
          const value = Number(check.value);
          const current = shape.multipleOf;
          if (current === undefined || isMultiple(value, current)) {
            shape.multipleOf = value;
          } else if (!isMultiple(current, value)) {
            reasons.push('several multipleOf');
          }
          break;
        }
        case 'number_format': {
          const format = String(check.format);
          if (format === 'safeint') {
            shape.integer = true;
            lower(Number.MIN_SAFE_INTEGER, true);
            upper(Number.MAX_SAFE_INTEGER, true);
          } else if (format === 'int32') {
            shape.integer = true;
            lower(-2147483648, true);
            upper(2147483647, true);
          } else if (format === 'uint32') {
            shape.integer = true;
            lower(0, true);
            upper(4294967295, true);
          } else if (format === 'float32') {
            lower(-3.4028234663852886e38, true);
            upper(3.4028234663852886e38, true);
          } else if (format !== 'float64') {
            reasons.push(`number format "${format}"`);
          }
          break;
        }
        default:
          reasons.push(foreign(check));
          break;
      }
    }
    return withReasons(shape, reasons);
  };

  /**
   * Checks after a custom `overwrite(fn)` see the result of the function and are not
   * carried over to the input; without checks after it acceptance is unchanged, only the output changes.
   */
  const overwritten = (input: Shape, after: readonly Def[]): Shape => {
    if (after.length === 0) {
      return input;
    }
    const post = after.filter((check) => check.check !== 'overwrite');
    return post.length === 0 ? exactShape('overwrite', input) : opaqueShape('check after overwrite', input);
  };

  const numberShape = (def: Def): Shape => {
    const all = checksOf(def);
    const first = all.findIndex((check) => check.check === 'overwrite');
    const before = first < 0 ? all : all.slice(0, first);
    return overwritten(withConditions(before, numberOf), first < 0 ? [] : all.slice(first));
  };

  const arrayShape = (def: Def, path: string): Shape => {
    const all = checksOf(def);
    const first = all.findIndex((check) => check.check === 'overwrite');
    const before = first < 0 ? all : all.slice(0, first);
    const element = visit(def.element, `${path}[]`);
    const build = (checks: readonly Def[]): Shape => {
      let minItems: number | undefined;
      let maxItems: number | undefined;
      const reasons: string[] = [];
      for (const check of checks) {
        if (check.check === 'min_length') {
          minItems = Math.max(minItems ?? 0, Number(check.minimum));
        } else if (check.check === 'max_length') {
          maxItems = Math.min(maxItems ?? Number.POSITIVE_INFINITY, Number(check.maximum));
        } else if (check.check === 'length_equals') {
          minItems = Math.max(minItems ?? 0, Number(check.length));
          maxItems = Math.min(maxItems ?? Number.POSITIVE_INFINITY, Number(check.length));
        } else {
          reasons.push(foreign(check));
        }
      }
      return withReasons(
        {
          kind: 'array',
          element,
          ...(minItems === undefined ? {} : { minItems }),
          ...(maxItems === undefined ? {} : { maxItems }),
        },
        reasons,
      );
    };
    return overwritten(withConditions(before, build), first < 0 ? [] : all.slice(first));
  };

  /** Any check on a kind that carries no shape checks (an object, a union…): `refine` and the like. */
  const plainChecks = (shape: Shape, def: Def): Shape =>
    withReasons(
      shape,
      checksOf(def).map((check) => (check.check === 'overwrite' ? 'overwrite' : foreign(check))),
    );

  const literal = (value: unknown, path: string): Shape => {
    if (typeof value === 'string') {
      return { kind: 'enum', values: [value] };
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
      return { kind: 'literal', value };
    }
    if (value === null) {
      return { kind: 'null' };
    }
    if (value === undefined) {
      return { kind: 'undefined' };
    }
    return fail(path, `a literal without a wire shape: ${typeof value}`);
  };

  /** The values the schema accepts in practice (`_zod.values`): for a numeric native enum these are numbers, not reverse names. */
  const valuesOf = (node: unknown, fallback: readonly unknown[]): readonly unknown[] => {
    const values = (node as { _zod?: { values?: unknown } })._zod?.values;
    return values instanceof Set ? [...values] : fallback;
  };

  /** The same node without its own checks (`refine`/`superRefine`): the probe parse sees only the shape. */
  const withoutChecks = (node: unknown, def: Def): unknown => {
    const checks = def.checks;
    const Constructor = (node as { _zod?: { constr?: unknown } })._zod?.constr;
    return Array.isArray(checks) && checks.length > 0 && typeof Constructor === 'function'
      ? new (Constructor as new (def: unknown) => unknown)({ ...def, checks: [] })
      : node;
  };

  /**
   * Whether the fields of an object (and of a record with a finite key set) are required follows
   * the BEHAVIOUR of the installed zod, by two parses:
   *
   * - `{}`: a field without an issue at its path may be absent
   *   (`optional`);
   * - all fields `undefined`: a field that cannot be absent but
   *   accepts `undefined` (`z.unknown()`, `z.any()`, `union([…,
   *   z.undefined()])` with zod 4.4) is `undefinedAccepted`: the writer may
   *   put `undefined`, over JSON the field disappears, and the reader requires it.
   *
   * The object is parsed WITHOUT its own checks (`refine`/`superRefine` of the object):
   * otherwise the check "at least one of a/b" with `path: ['b']` made `b`
   * "required", and the `upper` bound stopped being a superset.
   * The schema is executed: `preprocess`/`transform`/`refine` of the fields see
   * `undefined`. If the parse threw, it goes field by field: a field that throws
   * on `undefined` is required (the reader will not survive its absence).
   * An asynchronous parse is a rejection: the contract is parsed synchronously.
   */
  const fieldPresence = (
    node: unknown,
    def: Def,
    names: readonly string[],
    child: (name: string) => unknown,
    path: string,
  ): Map<string, { readonly optional: boolean; readonly undefinedAccepted: boolean }> | null => {
    if (typeof (node as { '~standard'?: { validate?: unknown } })['~standard']?.validate !== 'function') {
      return null;
    }
    // Object checks (refine with path) do not tell whether a field may be absent: the object is parsed without them.
    const probe = withoutChecks(node, def);
    const rejected = (value: unknown): Set<string> | null => {
      const outcome = validateStandard(probe, value);
      if (outcome.kind === 'async') {
        return fail(
          path,
          'an asynchronous schema (async refine/transform): whether the fields are required cannot be determined synchronously',
        );
      }
      if (outcome.kind === 'threw') {
        return null;
      }
      const keys = new Set<string>();
      for (const issue of outcome.kind === 'issues' ? outcome.issues : []) {
        if (issue.head !== undefined) {
          keys.add(issue.head);
        }
      }
      return keys;
    };
    const one = (name: string): boolean => {
      const outcome = validateStandard(child(name), undefined);
      if (outcome.kind === 'async') {
        return fail(
          path === '' ? name : `${path}.${name}`,
          'an asynchronous schema (async refine/transform): whether the field is required cannot be determined synchronously',
        );
      }
      return outcome.kind === 'value';
    };
    const absent = rejected({});
    const blank = rejected(Object.fromEntries(names.map((name) => [name, undefined])));
    const result = new Map<string, { readonly optional: boolean; readonly undefinedAccepted: boolean }>();
    for (const name of names) {
      const optional = absent === null ? one(name) : !absent.has(name);
      const takesUndefined = blank === null ? one(name) : !blank.has(name);
      result.set(name, { optional, undefinedAccepted: !optional && takesUndefined });
    }
    return result;
  };

  const objectShape = (node: unknown, def: Def, path: string): Shape => {
    const fields: Record<string, FieldShape> = {};
    const shape = def.shape as Record<string, unknown>;
    const presence = fieldPresence(node, def, Object.keys(shape), (name) => shape[name], path);
    for (const name of Object.keys(shape)) {
      const child = shape[name];
      const inner = withoutUndefined(visit(child, path === '' ? name : `${path}.${name}`));
      const optin = (child as { _zod?: { optin?: string } })._zod?.optin;
      const behaviour = presence?.get(name);
      setOwn(
        fields,
        name,
        behaviour === undefined
          ? {
              optional: optin === 'optional' || optin === 'defaulted' || inner.hadUndefined,
              shape: inner.shape,
            }
          : {
              optional: behaviour.optional,
              ...(behaviour.undefinedAccepted ? { undefinedAccepted: true as const } : {}),
              shape: inner.shape,
            },
      );
    }
    const catchall = def.catchall;
    if (catchall === undefined) {
      return { kind: 'object', fields, unknownKeys: 'strip' };
    }
    const rest = defOf(catchall, `${path}{*}`).type;
    if (rest === 'never') {
      return { kind: 'object', fields, unknownKeys: 'reject' };
    }
    return { kind: 'object', fields, unknownKeys: 'keep', rest: visit(catchall, `${path}{*}`) };
  };

  const recordShape = (node: unknown, def: Def, path: string): Shape => {
    const key = canonicalShape(visit(def.keyType, `${path}{key}`));
    const value = visit(def.valueType, `${path}{*}`);
    const loose = def.mode === 'loose';
    if (key.kind === 'enum') {
      // A finite key set: zod 4 requires each one (except partialRecord) and rejects foreign ones (except looseRecord).
      const presence = fieldPresence(node, def, key.values, () => def.valueType, path);
      const fields: Record<string, FieldShape> = {};
      const inner = withoutUndefined(value);
      for (const name of key.values) {
        const behaviour = presence?.get(name);
        setOwn(
          fields,
          name,
          behaviour === undefined
            ? { optional: def.partial === true, shape: inner.shape }
            : {
                optional: behaviour.optional,
                ...(behaviour.undefinedAccepted ? { undefinedAccepted: true as const } : {}),
                shape: inner.shape,
              },
        );
      }
      return loose
        ? { kind: 'object', fields, unknownKeys: 'keep', rest: { kind: 'unknown' } }
        : { kind: 'object', fields, unknownKeys: 'reject' };
    }
    if (loose) {
      return opaqueShape(
        'looseRecord: keys outside the key schema pass without a value check',
        { kind: 'record', key: { kind: 'string' }, value: { kind: 'unknown' } },
        { kind: 'record', key, value },
      );
    }
    return { kind: 'record', key, value };
  };

  const intersection = (def: Def, path: string): Shape => {
    const left = canonicalShape(visit(def.left, path));
    const right = canonicalShape(visit(def.right, path));
    if (left.kind !== 'object' || right.kind !== 'object') {
      return fail(
        path,
        'an intersection of something other than two objects: the wire shape cannot be derived unambiguously',
      );
    }
    if (left.unknownKeys === 'reject' || right.unknownKeys === 'reject') {
      return fail(path, 'an intersection with a strict object rejects the fields of the second part');
    }
    const fields: Record<string, FieldShape> = {};
    let lossy = false;
    const restOf = (side: ShapeOf<'object'>): Shape | undefined =>
      side.unknownKeys === 'keep' ? (side.rest ?? { kind: 'unknown' }) : undefined;
    for (const [own, other] of [
      [left, right],
      [right, left],
    ] as const) {
      for (const [name, field] of Object.entries(own.fields)) {
        const twin = Object.hasOwn(other.fields, name) ? other.fields[name] : undefined;
        if (twin !== undefined && stableJson(twin.shape) !== stableJson(field.shape)) {
          return fail(
            path === '' ? name : `${path}.${name}`,
            'a field in both parts of the intersection with a different shape',
          );
        }
        // A field of one part is extra for the other: with its catchall it must pass that too.
        const otherRest = restOf(other);
        if (
          twin === undefined &&
          otherRest !== undefined &&
          otherRest.kind !== 'unknown' &&
          stableJson(otherRest) !== stableJson(field.shape)
        ) {
          lossy = true;
        }
        const optional = field.optional && (twin?.optional ?? true);
        // The intersection accepts an explicit undefined only if both parts accept it.
        const takes = (side: FieldShape | undefined): boolean =>
          side === undefined || side.optional || side.undefinedAccepted === true;
        setOwn(fields, name, {
          optional,
          ...(!optional && takes(field) && takes(twin) ? { undefinedAccepted: true as const } : {}),
          shape: field.shape,
        });
      }
    }
    const rests = [restOf(left), restOf(right)].filter((rest): rest is Shape => rest !== undefined);
    const typed = rests.filter((rest) => rest.kind !== 'unknown');
    if (new Set(typed.map((rest) => stableJson(rest))).size > 1) {
      lossy = true;
    }
    const merged: Shape =
      rests.length === 0
        ? { kind: 'object', fields, unknownKeys: 'strip' }
        : {
            kind: 'object',
            fields,
            unknownKeys: 'keep',
            rest: lossy ? { kind: 'unknown' } : (typed[0] ?? { kind: 'unknown' }),
          };
    return lossy ? opaqueShape('an intersection of objects with catchall', merged) : merged;
  };

  /**
   * The default value as a JSON string if it is constant: it is read twice
   * (a default function like \`() => randomUUID()\` gives different values). A function
   * or a value without a JSON form is \`undefined\`: a match of the copies then does not
   * prove the same output.
   */
  const defaultOf = (def: Def): string | undefined => {
    try {
      const first = stableJson(def.defaultValue);
      const second = stableJson(def.defaultValue);
      return first === undefined || first !== second ? undefined : first;
    } catch {
      return undefined;
    }
  };

  /**
   * How many members a tuple requires IN PRACTICE: parsing arrays of `undefined`
   * of length 0, 1, …: the first length without an issue at the root (a length shorter than
   * required). Whether a member accepts `undefined` and whether it may be absent are
   * different things: `z.tuple([z.unknown()])` in zod 4.6 rejects `[]`. If it could not be
   * learned, `undefined` (the length follows the optional trailing members).
   */
  const tupleRequired = (node: unknown, def: Def, length: number): number | undefined => {
    const probe = withoutChecks(node, def);
    for (let count = 0; count <= length; count += 1) {
      const outcome = validateStandard(probe, new Array<undefined>(count).fill(undefined));
      if (outcome.kind === 'async' || outcome.kind === 'threw') {
        return undefined;
      }
      // An issue for a member that is ABSENT from the input, or at the root, means a length shorter than required; a member that
      // got undefined is rejected for its value, not for the length.
      if (
        outcome.kind === 'value' ||
        outcome.issues.every((issue) => issue.head !== undefined && Number(issue.head) < count)
      ) {
        return count;
      }
    }
    return undefined;
  };

  /** The schema output equals its input: a simple kind without coercion, transformation or overwrite. */
  const preserves = (node: unknown): boolean => {
    const def = (node as { _zod?: { def?: Def } } | null)?._zod?.def;
    if (def === undefined || def.coerce === true) {
      return false;
    }
    if (checksOf(def).some((check) => check.check === 'overwrite')) {
      return false;
    }
    switch (def.type) {
      case 'string':
      case 'number':
      case 'int':
      case 'boolean':
      case 'null':
      case 'literal':
      case 'enum':
      case 'template_literal':
      case 'unknown':
      case 'any':
        return true;
      case 'optional':
      case 'nullable':
      case 'readonly':
        return preserves(def.innerType);
      default:
        return false;
    }
  };

  /** Input and output constraints of `pipe` over one value: they add up if the kind is the same and simple. */
  const piped = (input: Shape, output: Shape): Shape | null => {
    const a = canonicalShape(input);
    const b = canonicalShape(output);
    if (b.kind === 'unknown') {
      return a;
    }
    // An "anything" input without a transformation: acceptance is exactly the output schema's.
    if (a.kind === 'unknown') {
      return b;
    }
    if (a.kind === 'string' && b.kind === 'string') {
      const minLength = Math.max(a.minLength ?? 0, b.minLength ?? 0);
      const maxLength = Math.min(
        a.maxLength ?? Number.POSITIVE_INFINITY,
        b.maxLength ?? Number.POSITIVE_INFINITY,
      );
      return {
        kind: 'string',
        ...(minLength === 0 ? {} : { minLength }),
        ...(maxLength === Number.POSITIVE_INFINITY ? {} : { maxLength }),
        patterns: [...(a.patterns ?? []), ...(b.patterns ?? [])],
        formats: [...(a.formats ?? []), ...(b.formats ?? [])],
        // One zod means one length unit: code points on either side mean them on both.
        ...(a.codePoints === true || b.codePoints === true ? { codePoints: true as const } : {}),
      };
    }
    if (a.kind === 'number' && b.kind === 'number') {
      if (a.multipleOf !== undefined && b.multipleOf !== undefined && a.multipleOf !== b.multipleOf) {
        return null;
      }
      const pick = (
        x: number | undefined,
        y: number | undefined,
        choose: (p: number, q: number) => number,
      ) => (x === undefined ? y : y === undefined ? x : choose(x, y));
      const merged = {
        kind: 'number' as const,
        ...(a.integer === true || b.integer === true ? { integer: true as const } : {}),
        minimum: pick(a.minimum, b.minimum, Math.max),
        exclusiveMinimum: pick(a.exclusiveMinimum, b.exclusiveMinimum, Math.max),
        maximum: pick(a.maximum, b.maximum, Math.min),
        exclusiveMaximum: pick(a.exclusiveMaximum, b.exclusiveMaximum, Math.min),
        multipleOf: a.multipleOf ?? b.multipleOf,
      };
      return Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined)) as Shape;
    }
    return null;
  };

  /** The acceptance bound of a node without its own opacity. */
  const bare = (shape: Shape): Shape =>
    shape.kind === 'opaque' && shape.exact === true ? shape.upper : shape;

  const pipe = (def: Def, path: string): Shape => {
    if (defOf(def.in, path).type === 'transform') {
      return opaqueShape('preprocess', { kind: 'unknown' });
    }
    const input = visit(def.in, path);
    if (typeof def.transform === 'function') {
      return opaqueShape(
        'a codec (stringbool, codec): the input is transformed before the output schema',
        input,
      );
    }
    if (defOf(def.out, path).type === 'transform') {
      return opaqueShape('transform', input);
    }
    const output = visit(def.out, path);
    if (canonicalShape(output).kind === 'unknown') {
      // The output schema checks nothing: acceptance is as for the input.
      return input;
    }
    if (!preserves(def.in)) {
      // The output sees the transformed input. The normalization is built-in and the output is fully described, so the behaviour is known.
      const known = determined(canonicalShape(input)) && determined(canonicalShape(output));
      const reason = 'pipe: the output schema sees the transformed input';
      return known
        ? {
            kind: 'opaque',
            reason,
            upper: bare(canonicalShape(input)),
            semantics: `pipe ${shapeKey(canonicalShape(input))} → ${shapeKey(canonicalShape(output))}`,
          }
        : opaqueShape(reason, input);
    }
    return piped(input, output) ?? opaqueShape('pipe', input);
  };

  const coerced = (shape: Shape, type: string): Shape => {
    const exact = canonicalShape(shape).kind === 'opaque' ? undefined : shape;
    // The coercion is built-in: the type and the checks after it are fully described, so two identical nodes behave the same.
    const semantics =
      exact === undefined ? {} : { semantics: `coerce ${type} ${shapeKey(canonicalShape(exact))}` };
    if (type === 'date') {
      return {
        ...opaqueShape(
          'coerce',
          { kind: 'unknown' },
          exact === undefined ? undefined : { kind: 'string', formats: ['toISOString'] },
        ),
        ...semantics,
      } as Shape;
    }
    return { ...opaqueShape('coerce', { kind: 'unknown' }, exact), ...semantics } as Shape;
  };

  /**
   * `z.json()` is a lazy union "string | number | boolean | null |
   * array of itself | record of itself". Recursion here is any JSON value, not
   * a rejection: on the JSON wire it is "anything that arrived" (`undefined` is not accepted
   * by the field: whether it is required is taken from the behaviour).
   */
  const jsonValue = (node: unknown, target: unknown): boolean => {
    const def = (target as { _zod?: { def?: Def } } | null)?._zod?.def;
    if (def?.type !== 'union' || !Array.isArray(def.options) || def.options.length !== 6) {
      return false;
    }
    const kinds = (def.options as unknown[]).map((option) => {
      const inner = (option as { _zod: { def: Def } })._zod.def;
      if (inner.type === 'array') {
        return inner.element === node ? 'array' : 'other';
      }
      if (inner.type === 'record') {
        return inner.valueType === node ? 'record' : 'other';
      }
      return inner.type;
    });
    return ['array', 'boolean', 'null', 'number', 'record', 'string'].every((kind) => kinds.includes(kind));
  };

  const kindShape = (node: unknown, def: Def, path: string): Shape => {
    switch (def.type) {
      case 'string':
        return stringShape(node, def);
      case 'number':
      case 'int':
        return numberShape(def);
      case 'boolean':
        return plainChecks({ kind: 'boolean' }, def);
      case 'bigint':
        return plainChecks({ kind: 'bigint' }, def);
      case 'date':
        return plainChecks({ kind: 'date' }, def);
      case 'null':
        return plainChecks({ kind: 'null' }, def);
      case 'undefined':
      case 'void':
        return plainChecks({ kind: 'undefined' }, def);
      case 'any':
      case 'unknown':
        return plainChecks({ kind: 'unknown' }, def);
      case 'never':
        return { kind: 'never' };
      case 'literal':
        return plainChecks(
          {
            kind: 'union',
            options: valuesOf(node, def.values as unknown[]).map((value) => literal(value, path)),
          },
          def,
        );
      case 'enum':
        return plainChecks(
          {
            kind: 'union',
            options: valuesOf(node, Object.values(def.entries as Record<string, unknown>)).map((value) =>
              literal(value, path),
            ),
          },
          def,
        );
      case 'template_literal':
        return plainChecks(
          { kind: 'template', pattern: String((node as { _zod: { pattern: RegExp } })._zod.pattern.source) },
          def,
        );
      case 'object':
        return plainChecks(objectShape(node, def, path), def);
      case 'record':
        return plainChecks(recordShape(node, def, path), def);
      case 'array':
        return arrayShape(def, path);
      case 'tuple': {
        const items = (def.items as unknown[]).map((item, index) => visit(item, `${path}[${index}]`));
        const minItems = tupleRequired(node, def, items.length);
        return plainChecks(
          {
            kind: 'tuple',
            items,
            ...(def.rest === undefined || def.rest === null ? {} : { rest: visit(def.rest, `${path}[...]`) }),
            ...(minItems === undefined ? {} : { minItems }),
          },
          def,
        );
      }
      case 'union': {
        // A discriminated union that zod cannot build (a tag through lazy, pipe…) throws on ANY parse.
        if (typeof def.discriminator === 'string') {
          const probe = validateStandard(node, {});
          if (probe.kind === 'threw') {
            return fail(
              path,
              `the discriminated union throws on every parse: ${describeThrown(probe.error)}`,
            );
          }
        }
        const options = (def.options as unknown[]).map((option, index) => visit(option, `${path}|${index}`));
        const union: Shape = { kind: 'union', options };
        // xor rejects a value matching two variants: it equals the union only if the variants do not overlap.
        const exclusive =
          def.inclusive === false && !optionsDisjoint(options.map((option) => canonicalShape(option)))
            ? opaqueShape('xor: the variants overlap', union)
            : union;
        return plainChecks(exclusive, def);
      }
      case 'intersection':
        return plainChecks(intersection(def, path), def);
      case 'optional':
        return plainChecks(
          { kind: 'union', options: [visit(def.innerType, path), { kind: 'undefined' }] },
          def,
        );
      case 'default':
      case 'prefault': {
        // Acceptance is as for optional; the output is the substituted value: the mirror cares which one.
        const accepted: Shape = {
          kind: 'union',
          options: [visit(def.innerType, path), { kind: 'undefined' }],
        };
        const value = defaultOf(def);
        return plainChecks(
          exactShape(
            value === undefined ? `${def.type}: function` : `${def.type} ${value}`,
            accepted,
            value === undefined ? undefined : `${def.type} ${value}`,
          ),
          def,
        );
      }
      case 'nullable':
        return plainChecks({ kind: 'union', options: [visit(def.innerType, path), { kind: 'null' }] }, def);
      case 'nonoptional':
        return plainChecks(withoutUndefined(visit(def.innerType, path)).shape, def);
      case 'readonly':
        return plainChecks(visit(def.innerType, path), def);
      case 'pipe':
        return plainChecks(pipe(def, path), def);
      case 'catch':
        return plainChecks(
          opaqueShape(
            'catch: a value outside the schema is silently replaced by the fallback',
            { kind: 'unknown' },
            visit(def.innerType, path),
          ),
          def,
        );
      case 'transform':
        return opaqueShape('transform', { kind: 'unknown' });
      case 'lazy': {
        if (typeof def.getter !== 'function') {
          return fail(path, 'lazy without a getter function');
        }
        const target = (def.getter as () => unknown)();
        return jsonValue(node, target) ? { kind: 'unknown' } : visit(target, path);
      }
      default:
        return fail(path, `schema kind "${def.type}" has no wire shape`);
    }
  };

  const visit = (node: unknown, path: string): Shape => {
    const def = defOf(node, path);
    if (active.has(node)) {
      return fail(path, 'a recursive schema: a snapshot of recursion is not supported');
    }
    if (depth >= CONTRACT_FORMAT.MAX_SHAPE_DEPTH) {
      return fail(
        path,
        `schema deeper than ${CONTRACT_FORMAT.MAX_SHAPE_DEPTH} levels (recursion through a lazy that builds a new schema every time?)`,
      );
    }
    active.add(node);
    depth += 1;
    try {
      const shape = kindShape(node, def, path);
      return def.coerce === true ? coerced(shape, def.type) : shape;
    } finally {
      depth -= 1;
      active.delete(node);
    }
  };

  return canonicalShape(visit(schema, ''));
}
