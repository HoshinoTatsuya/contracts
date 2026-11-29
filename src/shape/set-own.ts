/**
 * An own enumerable property of a dictionary, by an assignment that does not
 * touch the prototype. `target[key] = value` with the key `__proto__` would replace
 * the object prototype instead of writing a field: the field would disappear from the snapshot, and in a payload
 * the received `__proto__` would become the prototype of the read result.
 */
export function setOwn<T>(target: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}
