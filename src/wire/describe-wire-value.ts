import type { WireValue } from '../types/wire-value.type';

/** A wire value for a finding text: `"scan-tasks"`, `90000`, `` `lock:${0}` `` (1 arg.). */
export function describeWireValue(value: WireValue): string {
  switch (value.type) {
    case 'string':
      return JSON.stringify(value.value);
    case 'number':
    case 'boolean':
      return String(value.value);
    case 'null':
      return 'null';
    case 'template':
      return `\`${value.value}\` (${value.arity} arg.)`;
  }
}
