import { CONTRACT_FORMAT } from '../constants/contract-format.constant';
import { FINDING_CODE } from '../constants/finding-code.constant';
import { ShapeComparisonError } from '../errors/shape-comparison.error';
import { canonicalShape } from '../shape/canonical-shape';
import { describeShape } from '../shape/describe-shape';
import { determined } from '../shape/determined';
import { formatRule } from '../shape/format-rule';
import { isMultiple } from '../shape/is-multiple';
import { ownField } from '../shape/own-field';
import { regexOf } from '../shape/regex-of';
import { shapeKey } from '../shape/shape-key';
import { stableJson } from '../shape/stable-json';
import { tupleMinimum } from '../shape/tuple-minimum';
import { withoutUndefined } from '../shape/without-undefined';
import type { CompareOutcome as Outcome } from '../types/compare-outcome.type';
import type { ExtraFieldsPolicy } from '../types/extra-fields-policy.type';
import type { Finding } from '../types/finding.type';
import type { FindingCode } from '../types/finding-code.type';
import type { Shape } from '../types/shape.type';
import type { ShapeOf } from '../types/shape-of.type';

/**
 * Compatibility by DIRECTION: everything the writer may send, the reader
 * must accept and understand the same way. The wire is JSON.
 *
 * Three outcomes, not two:
 *
 * - a violation is what the reader will reject or misunderstand: a field that
 *   it requires and the writer does not put or may omit; a field that
 *   a strict reader will reject; an incompatible kind; a wire string that
 *   the reader does not know; a reader constraint stricter than the writer's; a value that
 *   JSON does not carry (`Date`, `bigint`, `undefined` in an array);
 * - "not proven" is a reader with semantics outside the shape (`opaque`: `coerce`,
 *   `transform`, `refine`, `catch`…), if the writer does not fit into what
 *   the reader surely accepts; a writer that passes fields outside the shape
 *   (`extraFields`) against a reader that will check them;
 * - compatible means proven.
 *
 * A field that the writer puts and the reader does not know and silently drops, and
 * an optional reader field that the writer does not put, are notes in
 * `compatible` mode (that is what a separate rollout looks like) and violations in
 * `aligned` mode: sides on the same version must know the same
 * fields, including a declared open writer (`looseObject`, `catchall`)
 * against a reader that drops the extra.
 *
 * `sameSource` compares two versions of ONE side (`checkEvolution`):
 * the same opaque node at the same path is a note, not "not proven"
 * (the snapshot does not see the function, but the shape around it did not change either).
 */
export function compareShapes(
  writerShape: Shape,
  readerShape: Shape,
  options: {
    readonly contract: string;
    readonly mode: 'compatible' | 'aligned';
    readonly writerExtraFields?: ExtraFieldsPolicy;
    readonly sameSource?: boolean;
  },
): Outcome {
  const { contract, mode } = options;
  const extraFields = options.writerExtraFields ?? 'refused';
  const finding = (code: FindingCode, path: string, message: string): Finding => ({
    contract,
    code,
    path,
    message,
  });
  const ok = (): Outcome => ({ violations: [], unproven: [], notes: [] });
  const fail = (code: FindingCode, path: string, message: string): Outcome => ({
    violations: [finding(code, path, message)],
    unproven: [],
    notes: [],
  });
  const unproven = (path: string, message: string): Outcome => ({
    violations: [],
    unproven: [finding(FINDING_CODE.notProven, path, message)],
    notes: [],
  });
  const note = (code: FindingCode, path: string, message: string): Outcome => ({
    violations: [],
    unproven: [],
    notes: [finding(code, path, message)],
  });
  const merge = (outcomes: readonly Outcome[]): Outcome => ({
    violations: outcomes.flatMap((outcome) => outcome.violations),
    unproven: outcomes.flatMap((outcome) => outcome.unproven),
    notes: outcomes.flatMap((outcome) => outcome.notes),
  });
  /** A violation in `aligned`, a note in `compatible`. */
  const strictInAligned = (code: FindingCode, path: string, message: string): Outcome =>
    mode === 'aligned' ? fail(code, path, message) : note(code, path, message);
  const clean = (outcome: Outcome): boolean =>
    outcome.violations.length === 0 && outcome.unproven.length === 0;
  const tolerable = (outcome: Outcome): boolean => outcome.violations.length === 0;
  const join = (path: string, name: string): string => (path === '' ? name : `${path}.${name}`);
  const where = (path: string): string => (path === '' ? 'root' : `"${path}"`);
  const typeChanged = (writer: Shape, reader: Shape, path: string): Outcome =>
    fail(
      FINDING_CODE.typeChanged,
      path,
      `${where(path)}: the writer sends ${describeShape(writer)}, the reader expects ${describeShape(reader)}`,
    );
  const narrowed = (path: string, detail: string): Outcome =>
    fail(
      FINDING_CODE.constraintNarrowed,
      path,
      `${where(path)}: the reader is stricter than the writer: ${detail}`,
    );
  const extraPolicy =
    extraFields === 'kept'
      ? "the writer forwards fields outside the shape (unknownFields: 'keep')"
      : 'the writer is a TypeScript type: nothing rejects fields outside the shape';

  /** A pattern literal from the snapshot, with its flags; a pattern that cannot be parsed accepts nothing. */
  const literalAccepts = (literal: string, value: string): boolean => regexOf(literal)?.test(value) ?? false;
  const templateAccepts = (pattern: string, value: string): boolean => {
    try {
      return new RegExp(pattern).test(value);
    } catch {
      return false;
    }
  };

  /** String length as the reader counts it: in code points (zod 4.6+) or in UTF-16 units. */
  const lengthFor = (reader: ShapeOf<'string'>, value: string): number =>
    reader.codePoints === true ? [...value].length : value.length;
  const stringAccepts = (reader: ShapeOf<'string'>, value: string): boolean =>
    lengthFor(reader, value) >= (reader.minLength ?? 0) &&
    lengthFor(reader, value) <= (reader.maxLength ?? Number.POSITIVE_INFINITY) &&
    (reader.patterns ?? []).every((pattern) => literalAccepts(pattern, value));

  const lowerBound = (shape: ShapeOf<'number'>): readonly [number, boolean] => {
    const inclusive = shape.minimum ?? Number.NEGATIVE_INFINITY;
    const exclusive = shape.exclusiveMinimum ?? Number.NEGATIVE_INFINITY;
    return exclusive >= inclusive ? [exclusive, exclusive !== Number.NEGATIVE_INFINITY] : [inclusive, false];
  };
  const upperBound = (shape: ShapeOf<'number'>): readonly [number, boolean] => {
    const inclusive = shape.maximum ?? Number.POSITIVE_INFINITY;
    const exclusive = shape.exclusiveMaximum ?? Number.POSITIVE_INFINITY;
    return exclusive <= inclusive ? [exclusive, exclusive !== Number.POSITIVE_INFINITY] : [inclusive, false];
  };

  const numbers = (writer: ShapeOf<'number'>, reader: ShapeOf<'number'>, path: string): Outcome => {
    const problems: string[] = [];
    if (reader.integer === true && writer.integer !== true) {
      problems.push('integers only, the writer may send fractions');
    }
    const [writerLow, writerLowExclusive] = lowerBound(writer);
    const [readerLow, readerLowExclusive] = lowerBound(reader);
    if (readerLow > writerLow || (readerLow === writerLow && readerLowExclusive && !writerLowExclusive)) {
      problems.push(
        `lower bound ${readerLowExclusive ? '>' : '≥'} ${readerLow}, the writer has ${Number.isFinite(writerLow) ? writerLow : 'no bound'}`,
      );
    }
    const [writerHigh, writerHighExclusive] = upperBound(writer);
    const [readerHigh, readerHighExclusive] = upperBound(reader);
    if (
      readerHigh < writerHigh ||
      (readerHigh === writerHigh && readerHighExclusive && !writerHighExclusive)
    ) {
      problems.push(
        `upper bound ${readerHighExclusive ? '<' : '≤'} ${readerHigh}, the writer has ${Number.isFinite(writerHigh) ? writerHigh : 'no bound'}`,
      );
    }
    if (
      reader.multipleOf !== undefined &&
      (writer.multipleOf === undefined || !isMultiple(writer.multipleOf, reader.multipleOf))
    ) {
      problems.push(`multiple of ${reader.multipleOf}`);
    }
    return problems.length === 0 ? ok() : narrowed(path, problems.join('; '));
  };

  /** A format written as `name{parameters}` → the name and the parameters without what checks it (an expression, the zod version). */
  const formatParts = (format: string): { readonly name: string; readonly rule: string } => {
    const brace = format.indexOf('{');
    if (brace < 0) {
      return { name: format, rule: '{}' };
    }
    try {
      const {
        pattern: _pattern,
        zod: _zod,
        ...rest
      } = JSON.parse(format.slice(brace)) as Record<string, unknown>;
      return { name: format.slice(0, brace), rule: stableJson(rest) };
    } catch {
      return { name: format, rule: '{}' };
    }
  };

  /** A writer Date over JSON is a `toISOString()` string: 24 characters, with a year outside 0000–9999 it is 27 (`+010000-…`). */
  const DATE_ON_WIRE = 'toISOString';
  /** Which of the reader string forms is guaranteed to accept any `toISOString()` string. */
  const dateStrings = (reader: ShapeOf<'string'>, path: string): Outcome => {
    const [low, high] = [reader.minLength ?? 0, reader.maxLength ?? Number.POSITIVE_INFINITY];
    if (low > 27 || high < 24) {
      return narrowed(
        path,
        `length ${low}–${high}, but the writer Date travels as a toISOString string of 24–27 characters`,
      );
    }
    const formats = (reader.formats ?? []).filter((format) => format !== DATE_ON_WIRE);
    if (low <= 24 && high >= 27 && formats.length === 0 && (reader.patterns ?? []).length === 0) {
      return ok();
    }
    return unproven(
      path,
      `${where(path)}: the writer Date travels as a toISOString string (with a year outside 0000–9999 it is the extended year "+010000-…"), but the reader checks ${[
        ...formats,
        ...(reader.patterns ?? []),
        ...(low > 24 || high < 27 ? [`length ${low}–${high}`] : []),
      ].join(', ')}: the snapshot does not prove that it will accept every date`,
    );
  };

  const strings = (writer: ShapeOf<'string'>, reader: ShapeOf<'string'>, path: string): Outcome => {
    if ((writer.formats ?? []).includes(DATE_ON_WIRE)) {
      return dateStrings(reader, path);
    }
    const problems: string[] = [];
    const doubts: string[] = [];
    // The length units of the sides may differ: a code point is one or two UTF-16 units.
    const writerUnits = writer.codePoints !== true;
    const readerUnits = reader.codePoints !== true;
    const writerMin = writer.minLength ?? 0;
    const writerMax = writer.maxLength ?? Number.POSITIVE_INFINITY;
    const guaranteedMin =
      writerUnits === readerUnits ? writerMin : writerUnits ? Math.ceil(writerMin / 2) : writerMin;
    const guaranteedMax = writerUnits === readerUnits ? writerMax : writerUnits ? writerMax : writerMax * 2;
    const unitNote =
      writerUnits === readerUnits
        ? ''
        : ` (the writer counts length in ${writerUnits ? 'UTF-16 units' : 'code points'}, the reader in ${readerUnits ? 'UTF-16 units' : 'code points'})`;
    if ((reader.minLength ?? 0) > guaranteedMin) {
      problems.push(
        `length at least ${reader.minLength}, the writer has ${writer.minLength ?? 0}${unitNote}`,
      );
    }
    if ((reader.maxLength ?? Number.POSITIVE_INFINITY) < guaranteedMax) {
      problems.push(
        `length at most ${reader.maxLength}, the writer has ${writer.maxLength ?? 'no ceiling'}${unitNote}`,
      );
    }
    for (const pattern of reader.patterns ?? []) {
      if (!(writer.patterns ?? []).includes(pattern)) {
        problems.push(`pattern ${pattern}, which the writer does not have`);
      }
    }
    for (const format of reader.formats ?? []) {
      if ((writer.formats ?? []).includes(format)) {
        continue;
      }
      // "A string that new Date() understands" (the lower bound of coerce.date) is given by datetime and ISO date.
      if (
        format === DATE_ON_WIRE &&
        (writer.formats ?? []).some((own) => ['datetime', 'date'].includes(formatParts(own).name))
      ) {
        continue;
      }
      const wanted = formatParts(format);
      const twin = (writer.formats ?? []).find((own) => {
        const parts = formatParts(own);
        return parts.name === wanted.name && parts.rule === wanted.rule;
      });
      if (twin === undefined) {
        problems.push(`format ${format}, which the writer does not have`);
      } else {
        doubts.push(
          `format ${wanted.name} is checked differently by the sides (${twin} vs ${format}): different zod versions?`,
        );
      }
    }
    return merge([
      problems.length === 0 ? ok() : narrowed(path, problems.join('; ')),
      doubts.length === 0
        ? ok()
        : unproven(path, `${where(path)}: ${doubts.join('; ')}: compatibility is not proven`),
    ]);
  };

  /**
   * Writer wire strings against a union reader are checked PER VARIANT:
   * a string is accepted if at least one variant cleanly accepts it; accepted only
   * by a variant without proof is "not proven". Comparing one string with
   * the whole union would come back here: an endless loop.
   */
  const enumAgainstUnion = (values: readonly string[], reader: ShapeOf<'union'>, path: string): Outcome => {
    const missing: string[] = [];
    const doubtful: Outcome[] = [];
    for (const value of values) {
      const tried = reader.options.map((option) => check({ kind: 'enum', values: [value] }, option, path));
      if (tried.some(clean)) {
        continue;
      }
      const maybe = tried.find(tolerable);
      if (maybe === undefined) {
        missing.push(value);
      } else {
        doubtful.push(maybe);
      }
    }
    return merge([
      missing.length === 0
        ? ok()
        : fail(
            FINDING_CODE.wireValueUnknown,
            path,
            `${where(path)}: the reader does not know the wire strings ${missing.map((value) => `"${value}"`).join(', ')}`,
          ),
      ...doubtful,
    ]);
  };

  const renameHint = (
    name: string,
    shape: Shape,
    candidates: Readonly<Record<string, { shape: Shape }>>,
    skip: (other: string) => boolean,
  ): string => {
    const target = stableJson(shape);
    const similar = Object.keys(candidates).filter(
      (other) => !skip(other) && stableJson((candidates[other] as { shape: Shape }).shape) === target,
    );
    return similar.length === 1 ? ` (looks like a rename "${name}" ↔ "${similar[0]}")` : '';
  };

  /** Fields outside the shape that the writer passes by its writer policy, against the reader policy. */
  const undeclaredExtras = (reader: ShapeOf<'object'>, path: string): Outcome => {
    const restPath = `${path}{*}`;
    if (reader.unknownKeys === 'reject') {
      return fail(
        FINDING_CODE.openToStrict,
        restPath,
        `${where(path)}: ${extraPolicy}, a strict reader will reject a message with them`,
      );
    }
    if (reader.unknownKeys === 'keep' && (reader.rest ?? { kind: 'unknown' }).kind !== 'unknown') {
      return unproven(
        restPath,
        `${where(path)}: ${extraPolicy}, but the reader checks extra fields as ${describeShape(reader.rest as Shape)}`,
      );
    }
    return ok();
  };

  const objects = (writer: ShapeOf<'object'>, reader: ShapeOf<'object'>, path: string): Outcome => {
    const outcomes: Outcome[] = [];
    for (const [name, field] of Object.entries(writer.fields)) {
      const fieldPath = join(path, name);
      const own = ownField(reader.fields, name);
      if (own === undefined) {
        const hint = renameHint(name, field.shape, reader.fields, (other) =>
          Object.hasOwn(writer.fields, other),
        );
        if (reader.unknownKeys === 'reject') {
          outcomes.push(
            fail(
              FINDING_CODE.fieldRejected,
              fieldPath,
              `${where(fieldPath)}: the writer puts a field that the strict reader does not know; the message will be rejected${hint}`,
            ),
          );
        } else if (reader.unknownKeys === 'keep') {
          outcomes.push(check(field.shape, reader.rest ?? { kind: 'unknown' }, fieldPath));
        } else {
          outcomes.push(
            strictInAligned(
              FINDING_CODE.fieldUnread,
              fieldPath,
              `${where(fieldPath)}: the writer puts a field that the reader does not know; it will be silently dropped${hint}`,
            ),
          );
        }
        continue;
      }
      if (!own.optional && (field.optional || field.undefinedAccepted === true)) {
        outcomes.push(
          fail(
            FINDING_CODE.fieldMayBeMissing,
            fieldPath,
            field.optional
              ? `${where(fieldPath)}: required for the reader, but the writer may omit it`
              : `${where(fieldPath)}: required for the reader, but the writer may put undefined; over JSON the field disappears`,
          ),
        );
      }
      outcomes.push(check(field.shape, own.shape, fieldPath));
    }
    for (const [name, field] of Object.entries(reader.fields)) {
      if (Object.hasOwn(writer.fields, name)) {
        continue;
      }
      const fieldPath = join(path, name);
      const hint = renameHint(name, field.shape, writer.fields, (other) =>
        Object.hasOwn(reader.fields, other),
      );
      if (!field.optional) {
        outcomes.push(
          fail(
            FINDING_CODE.fieldRequiredMissing,
            fieldPath,
            `${where(fieldPath)}: the reader requires the field, but the writer does not put it${hint}`,
          ),
        );
        continue;
      }
      // A declared open writer may put this name too, with the value of its catchall;
      // a writer passing fields outside the shape, with any value.
      // A reader field of "anything" accepts any value, including one coming from a spread or catchall.
      const sent =
        field.shape.kind === 'unknown'
          ? ok()
          : writer.unknownKeys === 'keep'
            ? check(propertyValue(writer.rest), field.shape, fieldPath)
            : writer.unknownKeys === 'strip' && extraFields !== 'refused'
              ? unproven(
                  fieldPath,
                  `${where(fieldPath)}: ${extraPolicy}: a field with this name may come with any value, the reader expects ${describeShape(field.shape)}`,
                )
              : ok();
      outcomes.push(
        tolerable(sent)
          ? merge([
              sent,
              strictInAligned(
                FINDING_CODE.fieldUnsent,
                fieldPath,
                `${where(fieldPath)}: the reader reads an optional field, but the writer does not put it${hint}`,
              ),
            ])
          : sent,
      );
    }
    if (writer.unknownKeys === 'keep') {
      const restPath = `${path}{*}`;
      if (reader.unknownKeys === 'reject') {
        outcomes.push(
          fail(
            FINDING_CODE.openToStrict,
            restPath,
            `${where(path)}: the writer may put arbitrary fields, a strict reader will reject the message`,
          ),
        );
      } else if (reader.unknownKeys === 'keep') {
        outcomes.push(check(propertyValue(writer.rest), reader.rest ?? { kind: 'unknown' }, restPath));
      } else {
        outcomes.push(
          strictInAligned(
            FINDING_CODE.fieldUnread,
            restPath,
            `${where(path)}: the reader silently drops the writer's arbitrary fields`,
          ),
        );
      }
    } else if (writer.unknownKeys === 'strip' && extraFields !== 'refused') {
      outcomes.push(undeclaredExtras(reader, path));
    }
    return merge(outcomes);
  };

  /**
   * A writer object against a reader union that has object variants.
   *
   * Tags are fields for which the writer and EVERY object variant of the
   * reader have exactly one string. A variant is chosen by ALL tags at once: a field
   * with the same string in all variants cuts nothing off; what distinguishes is
   * the field value or a combination of values. So the choice depends neither on
   * the field order nor on which tag is "first".
   *
   * - exactly one variant matched: compare with it (paths are inside the variant);
   * - none matched: `wire-value-unknown` for every tag whose strings
   *   the reader does not know; it knows each one separately but not the combination:
   *   `union-option-unmatched`;
   * - tags do not distinguish the variants (several matched): shape comparison: accepted
   *   if at least one variant accepts the whole writer shape (proven
   *   before "not proven"); otherwise `union-option-unmatched` with the reason and
   *   the closest variant in the text, not silently the violations of "the closest one".
   *
   * A variant of another kind (a record) that accepts the whole writer shape also
   * accepts the message.
   */
  const objectUnionReader = (
    writer: ShapeOf<'object'>,
    objects: readonly ShapeOf<'object'>[],
    reader: ShapeOf<'union'>,
    path: string,
  ): Outcome => {
    // A tag is a field with one value: a string (an `enum` of one) or a literal (`200`, `true`).
    // The key distinguishes the kind so that the string "200" and the number 200 do not match; the text shows the value itself.
    const tagOf = (shape: ShapeOf<'object'>, name: string): string | undefined => {
      const field = ownField(shape.fields, name);
      if (field === undefined) {
        return undefined;
      }
      if (field.shape.kind === 'enum' && field.shape.values.length === 1) {
        return `s${field.shape.values[0]}`;
      }
      return field.shape.kind === 'literal' ? `l${String(field.shape.value)}` : undefined;
    };
    const label = (key: string | undefined): string => String(key).slice(1);
    // A writer field with several tag values (`'a' | 'b'`, `200 | 400`, `boolean`): one variant per value.
    const singles = (shape: Shape): Shape[] | undefined => {
      const one = (option: Shape): Shape[] =>
        option.kind === 'enum' ? option.values.map((value) => ({ kind: 'enum', values: [value] })) : [option];
      if (shape.kind === 'enum' && shape.values.length > 1) {
        return one(shape);
      }
      if (shape.kind === 'boolean') {
        return [
          { kind: 'literal', value: false },
          { kind: 'literal', value: true },
        ];
      }
      if (
        shape.kind === 'union' &&
        shape.options.every((option) => option.kind === 'enum' || option.kind === 'literal')
      ) {
        return shape.options.flatMap(one);
      }
      return undefined;
    };
    if (objects.length > 1) {
      for (const [name, field] of Object.entries(writer.fields)) {
        const split = singles(field.shape);
        if (split !== undefined && objects.every((option) => tagOf(option, name) !== undefined)) {
          return merge(
            split.map((value) =>
              check(
                { ...writer, fields: { ...writer.fields, [name]: { ...field, shape: value } } },
                reader,
                path,
              ),
            ),
          );
        }
      }
    }
    const tags =
      objects.length > 1
        ? Object.keys(writer.fields).filter(
            (name) =>
              tagOf(writer, name) !== undefined &&
              objects.every((option) => tagOf(option, name) !== undefined),
          )
        : [];
    const matching = objects.filter((option) =>
      tags.every((tag) => tagOf(option, tag) === tagOf(writer, tag)),
    );
    const others = (): Outcome[] =>
      reader.options
        .filter((option) => option.kind !== 'object')
        .map((option) => check(writer, option, path));
    const best = (tried: readonly Outcome[]): Outcome | undefined =>
      tried.find(clean) ?? tried.find(tolerable);
    const [only] = matching;
    if (matching.length === 1 && only !== undefined) {
      const outcome = check(writer, only, path);
      return clean(outcome) ? outcome : (best([...others(), outcome]) ?? outcome);
    }
    const other = best(others());
    if (other !== undefined && clean(other)) {
      return other;
    }
    if (matching.length === 0) {
      if (other !== undefined) {
        return other;
      }
      const unknown = tags.filter(
        (tag) => !objects.some((option) => tagOf(option, tag) === tagOf(writer, tag)),
      );
      if (unknown.length > 0) {
        return merge(
          unknown.map((tag) =>
            fail(
              FINDING_CODE.wireValueUnknown,
              join(path, tag),
              `${where(join(path, tag))}: the reader does not know the variant "${label(tagOf(writer, tag))}"`,
            ),
          ),
        );
      }
      return fail(
        FINDING_CODE.unionOptionUnmatched,
        path,
        `${where(path)}: the tag combination ${tags.map((tag) => `${tag}="${label(tagOf(writer, tag))}"`).join(', ')} matches no reader variant, although it knows every string`,
      );
    }
    const tried = matching.map((option) => check(writer, option, path));
    const accepted = best(other === undefined ? tried : [...tried, other]);
    if (accepted !== undefined) {
      return firstMatch(accepted, tried, path);
    }
    const closest = [...tried].sort((a, b) => a.violations.length - b.violations.length)[0] as Outcome;
    return fail(
      FINDING_CODE.unionOptionUnmatched,
      path,
      `${where(path)}: tags ${tags.length === 0 ? '(none)' : tags.map((tag) => `"${tag}"`).join(', ')} do not distinguish ${matching.length} reader variants, and none accepts the whole writer shape; the closest is the variant with violations: ${closest.violations.map((item) => item.message).join('; ')}`,
    );
  };

  /**
   * zod returns the FIRST matching union variant, and the snapshot does not store the order
   * of variants (the canonical form sorts them). If the message
   * is also accepted by a variant that will drop writer fields, that one may
   * turn out to be first: in `aligned` this is "not proven", in `compatible`
   * a `field-unread` note.
   */
  const firstMatch = (accepted: Outcome, tried: readonly Outcome[], path: string): Outcome => {
    if (!clean(accepted) || accepted.notes.some((item) => item.code === FINDING_CODE.fieldUnread)) {
      return accepted;
    }
    const strips = tried.find((outcome) =>
      mode === 'aligned'
        ? outcome.unproven.length === 0 &&
          outcome.violations.length > 0 &&
          outcome.violations.every((item) => item.code === FINDING_CODE.fieldUnread)
        : clean(outcome) && outcome.notes.some((item) => item.code === FINDING_CODE.fieldUnread),
    );
    if (strips === undefined) {
      return accepted;
    }
    const lost = (mode === 'aligned' ? strips.violations : strips.notes)
      .filter((item) => item.code === FINDING_CODE.fieldUnread)
      .map((item) => `"${item.path}"`)
      .join(', ');
    const message = `${where(path)}: zod returns the first matching variant, and the snapshot does not store the order of variants; the message will also be accepted by a variant that will drop ${lost}`;
    return merge([
      accepted,
      mode === 'aligned' ? unproven(path, message) : note(FINDING_CODE.fieldUnread, path, message),
    ]);
  };

  const unionReader = (writer: Shape, reader: ShapeOf<'union'>, path: string): Outcome => {
    if (writer.kind === 'enum') {
      return enumAgainstUnion(writer.values, reader, path);
    }
    if (writer.kind === 'object') {
      const objects = reader.options.filter(
        (option): option is ShapeOf<'object'> => option.kind === 'object',
      );
      if (objects.length > 0) {
        return objectUnionReader(writer, objects, reader, path);
      }
    }
    const tried = reader.options.map((option) => check(writer, option, path));
    const accepted = tried.find(clean) ?? tried.find(tolerable);
    if (accepted !== undefined) {
      return firstMatch(accepted, tried, path);
    }
    const sameKind = reader.options
      .map((option, index) => ({ option, outcome: tried[index] as Outcome }))
      .filter(({ option }) => option.kind === writer.kind)
      .sort((a, b) => a.outcome.violations.length - b.outcome.violations.length);
    const [closest] = sameKind;
    if (closest !== undefined) {
      return closest.outcome;
    }
    return fail(
      FINDING_CODE.unionOptionUnmatched,
      path,
      `${where(path)}: the writer sends ${describeShape(writer)}, no reader variant (${describeShape(reader)}) accepts it`,
    );
  };

  /**
   * A reader with semantics outside the shape. The writer fits into what is surely
   * accepted (`lower`): proven; goes beyond the superset (`upper`):
   * surely a violation; otherwise "not proven".
   */
  const opaqueReader = (writer: Shape, reader: ShapeOf<'opaque'>, path: string): Outcome => {
    if (reader.lower !== undefined) {
      const exact = check(writer, reader.lower, path);
      if (clean(exact)) {
        return exact;
      }
    }
    const bound = check(writer, reader.upper, path);
    if (!tolerable(bound)) {
      return bound;
    }
    return merge([
      bound,
      unproven(
        path,
        `${where(path)}: the reader is ${describeShape(reader)}: what it will accept of "${describeShape(writer)}" the shape does not express${
          reader.lower === undefined ? '' : ` (surely: ${describeShape(reader.lower)})`
        }; compatibility is not proven`,
      ),
    ]);
  };

  /**
   * The value of a writer record property or extra field on the wire: a property with
   * the value `undefined` is dropped by JSON entirely: it does not arrive, rather than
   * arriving as `undefined`.
   */
  const propertyValue = (shape: Shape | undefined): Shape =>
    withoutUndefined(shape ?? { kind: 'unknown' }).shape;

  /** A writer array element or tuple member: `undefined` travels over JSON as `null`. */
  const element = (writer: Shape, reader: Shape, path: string): Outcome => {
    const { shape: defined, hadUndefined } = withoutUndefined(writer);
    if (!hadUndefined) {
      return check(writer, reader, path);
    }
    const nulls = check({ kind: 'null' }, reader, path);
    return merge([
      check(defined, reader, path),
      tolerable(nulls)
        ? nulls
        : fail(
            FINDING_CODE.jsonLossy,
            path,
            `${where(path)}: the writer may put undefined; over JSON it travels as null, and the reader will not accept null`,
          ),
    ]);
  };

  /** The lengths a writer tuple may send: required members from below, the rest without a ceiling. */
  const tupleLengths = (writer: ShapeOf<'tuple'>): readonly [number, number] => [
    tupleMinimum(writer),
    writer.rest === undefined ? writer.items.length : Number.POSITIVE_INFINITY,
  ];

  // A safety fuse: a loop in the comparison (or a shape deeper than any real one) is a rejection with a path, not a stack overflow.
  let depth = 0;
  const check = (writer: Shape, reader: Shape, path: string): Outcome => {
    if (depth >= CONTRACT_FORMAT.MAX_COMPARE_DEPTH) {
      throw new ShapeComparisonError(
        contract,
        path,
        `shape comparison went deeper than ${CONTRACT_FORMAT.MAX_COMPARE_DEPTH} levels: a loop in the comparison or a shape deeper than any real one; "compatible" is not proven`,
      );
    }
    depth += 1;
    try {
      return checkAt(writer, reader, path);
    } finally {
      depth -= 1;
    }
  };

  const checkAt = (writer: Shape, reader: Shape, path: string): Outcome => {
    if (writer.kind === 'never') {
      return ok();
    }
    // The behaviour is fully described without user functions and is the same, so it is accepted the same way.
    if (
      writer.kind === 'opaque' &&
      reader.kind === 'opaque' &&
      writer.semantics !== undefined &&
      determined(writer) &&
      shapeKey(writer) === shapeKey(reader)
    ) {
      return ok();
    }
    if (
      options.sameSource === true &&
      writer.kind === 'opaque' &&
      reader.kind === 'opaque' &&
      shapeKey(writer) === shapeKey(reader)
    ) {
      return note(
        FINDING_CODE.notProven,
        path,
        `${where(path)}: ${describeShape(reader)} is the same in both versions; the snapshot does not see a change of the function itself`,
      );
    }
    if (writer.kind === 'opaque') {
      return check(writer.upper, reader, path);
    }
    if (reader.kind === 'unknown') {
      return ok();
    }
    if (reader.kind === 'opaque') {
      // The node changes only the output (default, trim): acceptance exactly as upper.
      return reader.exact === true ? check(writer, reader.upper, path) : opaqueReader(writer, reader, path);
    }
    if (writer.kind === 'union') {
      return merge(writer.options.map((option) => check(option, reader, path)));
    }
    if (writer.kind === 'bigint' || reader.kind === 'bigint') {
      return fail(
        FINDING_CODE.jsonLossy,
        path,
        `${where(path)}: bigint does not survive JSON (JSON.stringify refuses)`,
      );
    }
    // A reader union is checked per variant: against a z.date() variant it is json-lossy, against a string it is toISOString.
    if (writer.kind === 'date' && reader.kind !== 'date' && reader.kind !== 'union') {
      // Over JSON a date travels as a toISOString() string; with a year outside 0000–9999 it is the extended year.
      return check({ kind: 'string', formats: [DATE_ON_WIRE] }, reader, path);
    }
    if (reader.kind === 'union') {
      return unionReader(writer, reader, path);
    }
    if (reader.kind === 'date') {
      return fail(
        FINDING_CODE.jsonLossy,
        path,
        `${where(path)}: the reader expects Date, but over JSON a date travels as a string; z.date() will reject it (use z.coerce.date() or z.iso.datetime())`,
      );
    }
    if (writer.kind === 'unknown') {
      return fail(
        FINDING_CODE.typeChanged,
        path,
        `${where(path)}: the writer does not describe the type (anything), the reader expects ${describeShape(reader)}`,
      );
    }
    switch (writer.kind) {
      case 'enum': {
        if (reader.kind === 'enum') {
          const missing = writer.values.filter((value) => !reader.values.includes(value));
          return missing.length === 0
            ? ok()
            : fail(
                FINDING_CODE.wireValueUnknown,
                path,
                `${where(path)}: the reader does not know the wire strings ${missing.map((value) => `"${value}"`).join(', ')}`,
              );
        }
        if (reader.kind === 'string') {
          const rejected = writer.values.filter((value) => !stringAccepts(reader, value));
          if (rejected.length > 0) {
            return narrowed(
              path,
              `will not accept the strings ${rejected.map((value) => `"${value}"`).join(', ')}`,
            );
          }
          // A format described only by an expression is checked by it; a format with a function (the zod version) cannot be checked.
          const unchecked: string[] = [];
          const failing = new Set<string>();
          for (const format of reader.formats ?? []) {
            const rule = formatRule(format);
            if (rule === undefined) {
              unchecked.push(format);
              continue;
            }
            for (const value of writer.values) {
              if (!rule.test(value)) {
                failing.add(value);
              }
            }
          }
          if (failing.size > 0) {
            return narrowed(
              path,
              `the reader format will not accept the strings ${[...failing].map((value) => `"${value}"`).join(', ')}`,
            );
          }
          return unchecked.length > 0
            ? unproven(
                path,
                `${where(path)}: the reader checks the format ${unchecked.join(', ')}, and the snapshot cannot check the writer strings ${writer.values.map((value) => `"${value}"`).join(', ')} against the format`,
              )
            : ok();
        }
        if (reader.kind === 'template') {
          const rejected = writer.values.filter((value) => !templateAccepts(reader.pattern, value));
          return rejected.length === 0
            ? ok()
            : narrowed(
                path,
                `pattern /${reader.pattern}/ will not accept ${rejected.map((value) => `"${value}"`).join(', ')}`,
              );
        }
        return typeChanged(writer, reader, path);
      }
      case 'literal': {
        if (reader.kind === 'literal') {
          return reader.value === writer.value
            ? ok()
            : fail(
                FINDING_CODE.literalChanged,
                path,
                `${where(path)}: the writer sends ${String(writer.value)}, the reader expects ${String(reader.value)}`,
              );
        }
        if (reader.kind === 'boolean' && typeof writer.value === 'boolean') {
          return ok();
        }
        if (reader.kind === 'number' && typeof writer.value === 'number') {
          const value = writer.value;
          return numbers(
            {
              kind: 'number',
              minimum: value,
              maximum: value,
              ...(Number.isInteger(value) ? { integer: true } : {}),
              ...(reader.multipleOf !== undefined && isMultiple(value, reader.multipleOf)
                ? { multipleOf: reader.multipleOf }
                : {}),
            },
            reader,
            path,
          );
        }
        return typeChanged(writer, reader, path);
      }
      case 'string':
        if (reader.kind === 'string') {
          return strings(writer, reader, path);
        }
        if (reader.kind === 'enum') {
          return fail(
            FINDING_CODE.wireValueUnknown,
            path,
            `${where(path)}: the writer may send any string, the reader accepts only ${describeShape(reader)}`,
          );
        }
        if (reader.kind === 'template') {
          return narrowed(path, `pattern /${reader.pattern}/, the writer may send any string`);
        }
        return typeChanged(writer, reader, path);
      case 'template':
        if (reader.kind === 'template') {
          return reader.pattern === writer.pattern
            ? ok()
            : narrowed(path, `pattern /${reader.pattern}/ instead of /${writer.pattern}/`);
        }
        if (reader.kind === 'string') {
          return strings({ kind: 'string', patterns: [`/${writer.pattern}/`] }, reader, path);
        }
        return typeChanged(writer, reader, path);
      case 'number':
        if (reader.kind !== 'number') {
          return typeChanged(writer, reader, path);
        }
        return merge([
          numbers(writer, reader, path),
          // A TypeScript type does not forbid NaN and infinity, and JSON carries them as null.
          extraFields === 'unchecked'
            ? note(
                FINDING_CODE.jsonLossy,
                path,
                `${where(path)}: the writer is a TypeScript type: number allows NaN and Infinity, over JSON they travel as null, and the reader will not accept null`,
              )
            : ok(),
        ]);
      case 'boolean':
        if (reader.kind === 'boolean') {
          return ok();
        }
        if (reader.kind === 'literal' && typeof reader.value === 'boolean') {
          return narrowed(path, `accepts only ${String(reader.value)}`);
        }
        return typeChanged(writer, reader, path);
      case 'date':
      case 'null':
      case 'undefined':
        return reader.kind === writer.kind ? ok() : typeChanged(writer, reader, path);
      case 'object':
        if (reader.kind === 'object') {
          return objects(writer, reader, path);
        }
        if (reader.kind === 'record') {
          const extras =
            writer.unknownKeys === 'keep'
              ? merge([
                  check({ kind: 'string' }, reader.key, `${path}{key}`),
                  check(propertyValue(writer.rest), reader.value, `${path}{*}`),
                ])
              : writer.unknownKeys === 'strip' && extraFields !== 'refused'
                ? unproven(
                    `${path}{*}`,
                    `${where(path)}: ${extraPolicy}, and the record reader will check each one`,
                  )
                : ok();
          return merge([
            ...Object.entries(writer.fields).map(([name, field]) =>
              merge([
                check({ kind: 'enum', values: [name] }, reader.key, `${join(path, name)}{key}`),
                check(field.shape, reader.value, join(path, name)),
              ]),
            ),
            extras,
          ]);
        }
        return typeChanged(writer, reader, path);
      case 'record':
        if (reader.kind === 'record') {
          return merge([
            check(writer.key, reader.key, `${path}{key}`),
            check(propertyValue(writer.value), reader.value, `${path}{*}`),
          ]);
        }
        if (reader.kind === 'object' && Object.values(reader.fields).every((field) => field.optional)) {
          if (reader.unknownKeys === 'reject') {
            return fail(
              FINDING_CODE.openToStrict,
              `${path}{*}`,
              `${where(path)}: the writer record may carry any keys, a strict reader will reject the message`,
            );
          }
          return merge([
            reader.unknownKeys === 'keep'
              ? check(propertyValue(writer.value), reader.rest ?? { kind: 'unknown' }, `${path}{*}`)
              : ok(),
            ...Object.entries(reader.fields).map(([name, field]) =>
              check(propertyValue(writer.value), field.shape, join(path, name)),
            ),
          ]);
        }
        return typeChanged(writer, reader, path);
      case 'array':
        if (reader.kind === 'array') {
          const problems: string[] = [];
          if ((reader.minItems ?? 0) > (writer.minItems ?? 0)) {
            problems.push(`at least ${reader.minItems} elements, the writer has ${writer.minItems ?? 0}`);
          }
          if ((reader.maxItems ?? Number.POSITIVE_INFINITY) < (writer.maxItems ?? Number.POSITIVE_INFINITY)) {
            problems.push(
              `at most ${reader.maxItems} elements, the writer has ${writer.maxItems ?? 'no ceiling'}`,
            );
          }
          return merge([
            problems.length === 0 ? ok() : narrowed(path, problems.join('; ')),
            element(writer.element, reader.element, `${path}[]`),
          ]);
        }
        return typeChanged(writer, reader, path);
      case 'tuple':
        if (reader.kind === 'array') {
          const [shortest, longest] = tupleLengths(writer);
          const problems: string[] = [];
          if ((reader.minItems ?? 0) > shortest) {
            problems.push(`at least ${reader.minItems} elements, the writer tuple has from ${shortest}`);
          }
          if ((reader.maxItems ?? Number.POSITIVE_INFINITY) < longest) {
            problems.push(
              `at most ${reader.maxItems} elements, the writer tuple has ${Number.isFinite(longest) ? `up to ${longest}` : 'a rest without a ceiling'}`,
            );
          }
          return merge([
            problems.length === 0 ? ok() : narrowed(path, problems.join('; ')),
            ...writer.items.map((item, index) => element(item, reader.element, `${path}[${index}]`)),
            ...(writer.rest === undefined ? [] : [element(writer.rest, reader.element, `${path}[...]`)]),
          ]);
        }
        if (reader.kind === 'tuple') {
          // The lengths the writer may send against the lengths the reader will accept.
          const [shortest, longest] = tupleLengths(writer);
          const [required, accepted] = tupleLengths(reader);
          const outcomes: Outcome[] = [];
          if (shortest < required) {
            outcomes.push(
              fail(
                FINDING_CODE.tupleLength,
                `${path}[${shortest}]`,
                `${where(path)}: the reader requires at least ${required} elements, the writer may send ${shortest}`,
              ),
            );
          }
          if (longest > accepted) {
            outcomes.push(
              fail(
                FINDING_CODE.tupleLength,
                Number.isFinite(longest) ? `${path}[${accepted}]` : `${path}[...]`,
                `${where(path)}: the writer may send ${Number.isFinite(longest) ? longest : 'any number of'} elements, the reader accepts at most ${accepted}`,
              ),
            );
          }
          // Every position the writer may take, against what the reader expects there.
          writer.items.forEach((item, index) => {
            const own = reader.items[index] ?? reader.rest;
            if (own !== undefined) {
              outcomes.push(element(item, own, `${path}[${index}]`));
            }
          });
          if (writer.rest !== undefined) {
            for (let index = writer.items.length; index < reader.items.length; index += 1) {
              outcomes.push(element(writer.rest, reader.items[index] as Shape, `${path}[${index}]`));
            }
            if (reader.rest !== undefined) {
              outcomes.push(element(writer.rest, reader.rest, `${path}[...]`));
            }
          }
          return merge(outcomes);
        }
        return typeChanged(writer, reader, path);
    }
  };

  return check(canonicalShape(writerShape), canonicalShape(readerShape), '');
}
