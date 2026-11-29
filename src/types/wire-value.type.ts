/**
 * A "wire" value that both sides must know the same way: a queue
 * name, a Redis key, a route, a time ceiling. `template` is a key
 * builder: a function whose arguments are substituted as `${0}`, `${1}` (`arity` is
 * the number of arguments), so the parameter name does not affect the comparison, while the order
 * does.
 */
export type WireValue =
  | { readonly type: 'string'; readonly value: string }
  | { readonly type: 'number'; readonly value: number }
  | { readonly type: 'boolean'; readonly value: boolean }
  | { readonly type: 'null' }
  | { readonly type: 'template'; readonly arity: number; readonly value: string };
