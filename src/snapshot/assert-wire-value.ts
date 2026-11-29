/**
 * A wire value from a foreign snapshot: the kind and exactly its fields. An unfamiliar field
 * or a value of the wrong type is a rejection: the comparison would compare what it does not understand.
 */
export function assertWireValue(value: unknown, fail: (detail: string) => never): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail('not an object');
  }
  const node = value as Record<string, unknown>;
  const fields: Readonly<Record<string, readonly string[]>> = {
    string: ['type', 'value'],
    number: ['type', 'value'],
    boolean: ['type', 'value'],
    null: ['type'],
    template: ['type', 'arity', 'value'],
  };
  const allowed =
    typeof node.type === 'string' && Object.hasOwn(fields, node.type) ? fields[node.type] : undefined;
  if (allowed === undefined) {
    fail(`unknown type ${JSON.stringify(node.type)}`);
    return;
  }
  const extra = Object.keys(node).filter((key) => !allowed.includes(key));
  if (extra.length > 0) {
    fail(`unfamiliar fields ${extra.join(', ')}`);
  }
  const valid =
    node.type === 'null' ||
    (node.type === 'string' && typeof node.value === 'string') ||
    (node.type === 'number' && typeof node.value === 'number' && Number.isFinite(node.value)) ||
    (node.type === 'boolean' && typeof node.value === 'boolean') ||
    (node.type === 'template' &&
      typeof node.value === 'string' &&
      typeof node.arity === 'number' &&
      Number.isInteger(node.arity) &&
      node.arity >= 0);
  if (!valid) {
    fail(`a value of the wrong kind for type ${String(node.type)}`);
  }
}
