import type { Shape } from '../types/shape.type';

/** A short shape description for a finding text: "string", "one of "a", "b"", "array number". */
export function describeShape(shape: Shape, depth = 0): string {
  const quoted = (values: readonly string[]): string => {
    const shown = values.slice(0, 6).map((value) => `"${value}"`);
    return values.length > 6 ? `${shown.join(', ')} and ${values.length - 6} more` : shown.join(', ');
  };
  switch (shape.kind) {
    case 'string':
      return 'string';
    case 'number':
      return shape.integer === true ? 'integer' : 'number';
    case 'boolean':
      return 'boolean';
    case 'bigint':
      return 'bigint';
    case 'date':
      return 'date';
    case 'null':
      return 'null';
    case 'undefined':
      return 'undefined';
    case 'unknown':
      return 'anything';
    case 'never':
      return 'nothing';
    case 'enum':
      return shape.values.length === 1 ? `string "${shape.values[0]}"` : `one of ${quoted(shape.values)}`;
    case 'literal':
      return `literal ${String(shape.value)}`;
    case 'template':
      return `string matching /${shape.pattern}/`;
    case 'object':
      return `object {${Object.keys(shape.fields).slice(0, 6).join(', ')}${Object.keys(shape.fields).length > 6 ? ', …' : ''}}`;
    case 'record':
      return `record ${depth > 1 ? '…' : describeShape(shape.value, depth + 1)}`;
    case 'array':
      return `array ${depth > 1 ? '…' : describeShape(shape.element, depth + 1)}`;
    case 'tuple':
      return `tuple of ${shape.items.length}`;
    case 'union':
      return shape.options.map((option) => describeShape(option, depth + 1)).join(' | ');
    case 'opaque':
      return `${describeShape(shape.upper, depth)} (${shape.reason})`;
  }
}
