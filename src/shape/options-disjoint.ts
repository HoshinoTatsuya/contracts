import type { Shape } from '../types/shape.type';

/**
 * Whether it is provable that no value matches two variants at once.
 * Needed for `z.xor`: an exclusive union rejects a value matching
 * several variants and equals an ordinary union only if the variants
 * do not overlap. "Could not prove" gives `false`.
 *
 * Distinguished are: the value kind (string, number, boolean, null, object, array),
 * disjoint string sets and literals, objects with a required tag field
 * with different single values.
 */
export function optionsDisjoint(options: readonly Shape[]): boolean {
  const family = (shape: Shape): string | null => {
    switch (shape.kind) {
      case 'string':
      case 'enum':
      case 'template':
        return 'string';
      case 'number':
        return 'number';
      case 'literal':
        return typeof shape.value;
      case 'boolean':
        return 'boolean';
      case 'object':
      case 'record':
        return 'object';
      case 'array':
      case 'tuple':
        return 'array';
      case 'null':
      case 'undefined':
      case 'bigint':
      case 'date':
        return shape.kind;
      default:
        return null;
    }
  };
  const tag = (shape: Shape, name: string): string | number | boolean | undefined => {
    if (shape.kind !== 'object' || !Object.hasOwn(shape.fields, name)) {
      return undefined;
    }
    const field = shape.fields[name];
    if (field === undefined || field.optional) {
      return undefined;
    }
    if (field.shape.kind === 'enum' && field.shape.values.length === 1) {
      return field.shape.values[0];
    }
    return field.shape.kind === 'literal' ? field.shape.value : undefined;
  };
  const pair = (a: Shape, b: Shape): boolean => {
    const left = family(a);
    const right = family(b);
    if (left === null || right === null) {
      return false;
    }
    if (left !== right) {
      return true;
    }
    if (a.kind === 'enum' && b.kind === 'enum') {
      return a.values.every((value) => !b.values.includes(value));
    }
    if (a.kind === 'literal' && b.kind === 'literal') {
      return a.value !== b.value;
    }
    if (a.kind === 'object' && b.kind === 'object') {
      return Object.keys(a.fields).some((name) => {
        const mine = tag(a, name);
        const theirs = tag(b, name);
        return mine !== undefined && theirs !== undefined && mine !== theirs;
      });
    }
    return false;
  };
  return options.every((a, index) => options.slice(index + 1).every((b) => pair(a, b)));
}
