import { SnapshotFormatError } from '../errors/snapshot-format.error';
import { regexOf } from '../shape/regex-of';
import type { Shape } from '../types/shape.type';

/**
 * A shape from a foreign document is structurally the one the comparison understands.
 * An unknown kind AND an unknown node key are a rejection: a comparison that skipped what
 * it does not understand (`exclusive` on a union, flags next to a pattern)
 * would answer "compatible" about what was not checked. A string pattern is a literal
 * `/…/flags` that compiles: otherwise the comparison would crash in the middle of the report.
 */
export function assertShape(value: unknown, source: string, path: string): asserts value is Shape {
  const keys: Readonly<Record<string, readonly string[]>> = {
    string: ['minLength', 'maxLength', 'patterns', 'formats', 'codePoints'],
    number: ['integer', 'minimum', 'exclusiveMinimum', 'maximum', 'exclusiveMaximum', 'multipleOf'],
    boolean: [],
    bigint: [],
    date: [],
    null: [],
    undefined: [],
    unknown: [],
    never: [],
    enum: ['values'],
    literal: ['value'],
    template: ['pattern'],
    object: ['fields', 'unknownKeys', 'rest'],
    record: ['key', 'value'],
    array: ['element', 'minItems', 'maxItems'],
    tuple: ['items', 'rest', 'minItems'],
    union: ['options'],
    opaque: ['reason', 'upper', 'lower', 'exact', 'semantics'],
  };
  const fail = (detail: string): never => {
    throw new SnapshotFormatError(source, `${path || '(root)'}: ${detail}`);
  };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail('the shape is not an object');
  }
  const node = value as Record<string, unknown>;
  const allowed =
    typeof node.kind === 'string' && Object.hasOwn(keys, node.kind) ? keys[node.kind] : undefined;
  if (allowed === undefined) {
    return fail(`unknown shape kind ${JSON.stringify(node.kind)}`);
  }
  const extra = Object.keys(node).filter((key) => key !== 'kind' && !allowed.includes(key));
  if (extra.length > 0) {
    fail(`unfamiliar keys of node "${String(node.kind)}": ${extra.join(', ')}`);
  }
  const numbers = (names: readonly string[]): void => {
    for (const name of names) {
      if (node[name] !== undefined && (typeof node[name] !== 'number' || Number.isNaN(node[name]))) {
        fail(`${name} is not a number`);
      }
    }
  };
  const strings = (name: string): readonly string[] => {
    const list = node[name];
    if (list === undefined) {
      return [];
    }
    if (!Array.isArray(list) || list.some((item) => typeof item !== 'string')) {
      return fail(`${name} is not a list of strings`);
    }
    return list as string[];
  };
  switch (node.kind) {
    case 'string':
      numbers(['minLength', 'maxLength']);
      for (const pattern of strings('patterns')) {
        if (regexOf(pattern) === null) {
          fail(`pattern ${JSON.stringify(pattern)} is not a /…/flags literal or does not compile`);
        }
      }
      strings('formats');
      if (node.codePoints !== undefined && node.codePoints !== true) {
        fail('codePoints is not true');
      }
      break;
    case 'number':
      numbers(['minimum', 'exclusiveMinimum', 'maximum', 'exclusiveMaximum', 'multipleOf']);
      if (node.integer !== undefined && node.integer !== true) {
        fail('integer is not true');
      }
      break;
    case 'enum':
      if (!Array.isArray(node.values) || node.values.some((item) => typeof item !== 'string')) {
        fail('enum without a list of strings');
      }
      if (new Set(node.values as string[]).size !== (node.values as string[]).length) {
        fail('enum with repeated strings');
      }
      break;
    case 'literal':
      if (typeof node.value !== 'number' && typeof node.value !== 'boolean') {
        fail('a literal that is neither a number nor a boolean');
      }
      break;
    case 'template':
      if (typeof node.pattern !== 'string') {
        fail('pattern without pattern');
      }
      try {
        new RegExp(node.pattern as string);
      } catch {
        fail(`pattern ${JSON.stringify(node.pattern)} does not compile`);
      }
      break;
    case 'object': {
      if (typeof node.fields !== 'object' || node.fields === null || Array.isArray(node.fields)) {
        fail('an object without fields');
      }
      if (node.unknownKeys !== 'strip' && node.unknownKeys !== 'reject' && node.unknownKeys !== 'keep') {
        fail(`unknown extra field policy ${JSON.stringify(node.unknownKeys)}`);
      }
      for (const [name, field] of Object.entries(node.fields as Record<string, unknown>)) {
        const entry = field as { optional?: unknown; undefinedAccepted?: unknown; shape?: unknown } | null;
        if (typeof entry !== 'object' || entry === null || typeof entry.optional !== 'boolean') {
          fail(`field ${name} without optional`);
        }
        if ((entry as { undefinedAccepted?: unknown }).undefinedAccepted !== undefined) {
          if (
            (entry as { undefinedAccepted?: unknown }).undefinedAccepted !== true ||
            (entry as { optional: boolean }).optional
          ) {
            fail(`field ${name}: undefinedAccepted is only true and only on a required field`);
          }
        }
        const fieldKeys = Object.keys(entry as object).filter(
          (key) => key !== 'optional' && key !== 'shape' && key !== 'undefinedAccepted',
        );
        if (fieldKeys.length > 0) {
          fail(`field ${name}: unfamiliar keys ${fieldKeys.join(', ')}`);
        }
        assertShape((entry as { shape?: unknown }).shape, source, path === '' ? name : `${path}.${name}`);
      }
      if (node.rest !== undefined) {
        if (node.unknownKeys !== 'keep') {
          fail(`rest on an object with policy ${String(node.unknownKeys)}: it does not keep extra fields`);
        }
        assertShape(node.rest, source, `${path}{*}`);
      }
      break;
    }
    case 'record':
      assertShape(node.key, source, `${path}{key}`);
      if (
        !['string', 'enum', 'template', 'number', 'union', 'opaque'].includes(
          (node.key as { kind: string }).kind,
        )
      ) {
        fail(`record key of kind "${(node.key as { kind: string }).kind}": a JSON key is a string`);
      }
      assertShape(node.value, source, `${path}{*}`);
      break;
    case 'array':
      numbers(['minItems', 'maxItems']);
      assertShape(node.element, source, `${path}[]`);
      break;
    case 'tuple':
      if (!Array.isArray(node.items)) {
        fail('a tuple without items');
      }
      numbers(['minItems']);
      (node.items as unknown[]).forEach((item, index) => {
        assertShape(item, source, `${path}[${index}]`);
      });
      if (node.rest !== undefined) {
        assertShape(node.rest, source, `${path}[...]`);
      }
      break;
    case 'union':
      if (!Array.isArray(node.options)) {
        fail('a union without options');
      }
      (node.options as unknown[]).forEach((option, index) => {
        assertShape(option, source, `${path}|${index}`);
      });
      break;
    case 'opaque':
      if (typeof node.reason !== 'string' || node.reason === '') {
        fail('an opaque node without reason');
      }
      assertShape(node.upper, source, path);
      if (node.lower !== undefined) {
        assertShape(node.lower, source, path);
      }
      if (node.exact !== undefined && (node.exact !== true || node.lower !== undefined)) {
        fail('exact is only true and without lower (acceptance exactly as for upper)');
      }
      if (node.semantics !== undefined && (typeof node.semantics !== 'string' || node.semantics === '')) {
        fail('semantics is not a string');
      }
      break;
    default:
      break;
  }
}
