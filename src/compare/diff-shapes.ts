import { FINDING_CODE } from '../constants/finding-code.constant';
import { canonicalShape } from '../shape/canonical-shape';
import { describeShape } from '../shape/describe-shape';
import { ownField } from '../shape/own-field';
import { shapeKey } from '../shape/shape-key';
import { stableJson } from '../shape/stable-json';
import { tupleMinimum } from '../shape/tuple-minimum';
import type { Finding } from '../types/finding.type';
import type { Shape } from '../types/shape.type';

/**
 * Mirror mode: two copies of one contract must match by shape
 * entirely: fields, optionality, wire strings, constraints, the unknown field
 * policy. PARSED shapes are compared, not text: a line break,
 * the field order, `'a' | 'b'` against `z.enum(['a', 'b'])` give no
 * divergence. Every difference is a separate finding with a path (`mirror-difference`).
 *
 * A match of the copies does not prove compatibility where the shape does not express
 * the semantics: two identically written `transform`s may call different
 * functions. So an opaque node (`opaque`) is a `not-proven` finding, and
 * a value that JSON does not carry (`Date`, `bigint`, `undefined` in an
 * array) is `json-lossy`, even if the copies matched.
 */
export function diffShapes(
  left: Shape,
  right: Shape,
  options: { readonly contract: string; readonly labels?: readonly [string, string] },
): Finding[] {
  const [here, there] = options.labels ?? ['here', 'there'];
  const findings: Finding[] = [];
  const at = (path: string): string => (path === '' ? 'root' : `"${path}"`);
  const add = (path: string, message: string): void => {
    findings.push({
      contract: options.contract,
      code: FINDING_CODE.mirrorDifference,
      path,
      message: `${at(path)}: ${message}`,
    });
  };
  const join = (path: string, name: string): string => (path === '' ? name : `${path}.${name}`);
  const quoted = (values: readonly string[]): string => values.map((value) => `"${value}"`).join(', ');
  const constraints = (shape: Shape): string => {
    const { kind: _kind, ...rest } = shape as Shape & Record<string, unknown>;
    return stableJson(rest);
  };

  /** Opaque nodes and what JSON does not carry, in one copy of the shape. */
  const hazards = (shape: Shape, path: string, inArray: boolean): void => {
    const push = (code: Finding['code'], message: string): void => {
      findings.push({ contract: options.contract, code, path, message: `${at(path)}: ${message}` });
    };
    switch (shape.kind) {
      case 'opaque':
        // The behaviour is fully described (default, built-in normalization, coerce): identical copies mean identical behaviour.
        if (shape.semantics === undefined) {
          push(
            FINDING_CODE.notProven,
            `${describeShape(shape)}: a match of the copies does not prove that the semantics outside the shape is the same`,
          );
          return;
        }
        hazards(shape.upper, path, inArray);
        return;
      case 'date':
      case 'bigint':
        push(FINDING_CODE.jsonLossy, `${describeShape(shape)} does not survive JSON`);
        return;
      case 'undefined':
        if (inArray) {
          push(FINDING_CODE.jsonLossy, 'undefined in an array travels over JSON as null');
        }
        return;
      case 'object':
        for (const [name, field] of Object.entries(shape.fields)) {
          hazards(field.shape, join(path, name), false);
        }
        if (shape.rest !== undefined) {
          hazards(shape.rest, `${path}{*}`, false);
        }
        return;
      case 'record':
        hazards(shape.value, `${path}{*}`, false);
        return;
      case 'array':
        hazards(shape.element, `${path}[]`, true);
        return;
      case 'tuple':
        shape.items.forEach((item, index) => {
          hazards(item, `${path}[${index}]`, true);
        });
        if (shape.rest !== undefined) {
          hazards(shape.rest, `${path}[...]`, true);
        }
        return;
      case 'union':
        for (const option of shape.options) {
          hazards(option, path, inArray);
        }
        return;
      default:
        return;
    }
  };

  const visit = (a: Shape, b: Shape, path: string): void => {
    // The reason text of an opaque node is for humans: the copies are compared without it.
    if (shapeKey(a) === shapeKey(b)) {
      return;
    }
    if (a.kind !== b.kind) {
      add(path, `${here} ${describeShape(a)}, ${there} ${describeShape(b)}`);
      return;
    }
    switch (a.kind) {
      case 'object': {
        const other = b as typeof a;
        const onlyHere = Object.keys(a.fields).filter((name) => !Object.hasOwn(other.fields, name));
        const onlyThere = Object.keys(other.fields).filter((name) => !Object.hasOwn(a.fields, name));
        for (const name of onlyHere) {
          add(join(path, name), `the field exists ${here}, not ${there}`);
        }
        for (const name of onlyThere) {
          add(join(path, name), `the field exists ${there}, not ${here}`);
        }
        for (const [name, field] of Object.entries(a.fields)) {
          const twin = ownField(other.fields, name);
          if (twin === undefined) {
            continue;
          }
          if (field.optional !== twin.optional) {
            add(
              join(path, name),
              `${here} ${field.optional ? 'optional' : 'required'}, ${there} ${twin.optional ? 'optional' : 'required'}`,
            );
          }
          if ((field.undefinedAccepted === true) !== (twin.undefinedAccepted === true)) {
            const shown = (accepted: boolean): string =>
              accepted ? 'accepts an explicit undefined' : 'does not accept an explicit undefined';
            add(
              join(path, name),
              `${here} ${shown(field.undefinedAccepted === true)}, ${there} ${shown(twin.undefinedAccepted === true)} (a writer with undefined loses the field over JSON)`,
            );
          }
          visit(field.shape, twin.shape, join(path, name));
        }
        if (a.unknownKeys !== other.unknownKeys) {
          const policy = { strip: 'drops', reject: 'rejects', keep: 'keeps' } as const;
          add(
            path,
            `unknown fields: ${here} ${policy[a.unknownKeys]}, ${there} ${policy[other.unknownKeys]}`,
          );
        } else if (a.unknownKeys === 'keep') {
          visit(a.rest ?? { kind: 'unknown' }, other.rest ?? { kind: 'unknown' }, `${path}{*}`);
        }
        return;
      }
      case 'enum': {
        const other = b as typeof a;
        const onlyHere = a.values.filter((value) => !other.values.includes(value));
        const onlyThere = other.values.filter((value) => !a.values.includes(value));
        if (onlyHere.length > 0) {
          add(path, `wire strings only ${here}: ${quoted(onlyHere)}`);
        }
        if (onlyThere.length > 0) {
          add(path, `wire strings only ${there}: ${quoted(onlyThere)}`);
        }
        return;
      }
      case 'array': {
        const other = b as typeof a;
        if (a.minItems !== other.minItems || a.maxItems !== other.maxItems) {
          add(
            path,
            `length bounds ${here} [${a.minItems ?? 0}, ${a.maxItems ?? '∞'}], ${there} [${other.minItems ?? 0}, ${other.maxItems ?? '∞'}]`,
          );
        }
        visit(a.element, other.element, `${path}[]`);
        return;
      }
      case 'record': {
        const other = b as typeof a;
        visit(a.key, other.key, `${path}{key}`);
        visit(a.value, other.value, `${path}{*}`);
        return;
      }
      case 'tuple': {
        const other = b as typeof a;
        if (a.items.length !== other.items.length) {
          add(path, `tuple ${here} of ${a.items.length}, ${there} of ${other.items.length}`);
        } else if (tupleMinimum(a) !== tupleMinimum(other)) {
          add(path, `tuple ${here} requires ${tupleMinimum(a)} members, ${there} ${tupleMinimum(other)}`);
        }
        a.items.forEach((item, index) => {
          const twin = other.items[index];
          if (twin !== undefined) {
            visit(item, twin, `${path}[${index}]`);
          }
        });
        if ((a.rest === undefined) !== (other.rest === undefined)) {
          add(
            path,
            `tuple rest exists ${a.rest === undefined ? there : here}, not ${a.rest === undefined ? here : there}`,
          );
        } else if (a.rest !== undefined && other.rest !== undefined) {
          visit(a.rest, other.rest, `${path}[...]`);
        }
        return;
      }
      case 'union': {
        const other = b as typeof a;
        const keys = new Set(other.options.map((option) => shapeKey(option)));
        const ownKeys = new Set(a.options.map((option) => shapeKey(option)));
        const onlyHere = a.options.filter((option) => !keys.has(shapeKey(option)));
        const onlyThere = other.options.filter((option) => !ownKeys.has(shapeKey(option)));
        const [single] = onlyHere;
        const [twin] = onlyThere;
        if (
          onlyHere.length === 1 &&
          onlyThere.length === 1 &&
          single !== undefined &&
          twin !== undefined &&
          single.kind === twin.kind
        ) {
          visit(single, twin, path);
          return;
        }
        for (const option of onlyHere) {
          add(path, `variant ${describeShape(option)} exists ${here}, not ${there}`);
        }
        for (const option of onlyThere) {
          add(path, `variant ${describeShape(option)} exists ${there}, not ${here}`);
        }
        return;
      }
      case 'opaque': {
        const other = b as typeof a;
        if (a.semantics !== other.semantics || (a.exact === true) !== (other.exact === true)) {
          add(
            path,
            `behaviour ${here} "${a.semantics ?? a.reason}", ${there} "${other.semantics ?? other.reason}"`,
          );
        }
        visit(a.upper, other.upper, path);
        if (shapeKey(a.lower ?? null) !== shapeKey(other.lower ?? null)) {
          add(
            path,
            `surely accepted ${here} ${a.lower === undefined ? 'nothing' : describeShape(a.lower)}, ${there} ${other.lower === undefined ? 'nothing' : describeShape(other.lower)}`,
          );
        }
        return;
      }
      default:
        add(path, `constraints ${here} ${constraints(a)}, ${there} ${constraints(b)}`);
    }
  };

  const a = canonicalShape(left);
  const b = canonicalShape(right);
  visit(a, b, '');
  hazards(a, '', false);
  hazards(b, '', false);
  const seen = new Set<string>();
  return findings.filter((finding) => {
    const key = `${finding.code} ${finding.path} ${finding.message}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}
