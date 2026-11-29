import type { EngineType } from './engine-type.type';

/**
 * A type kind that is the same for all compilers: the order of checks in the adapter
 * repeats the order of shape parsing (a compiler error before `any`, a literal
 * before a primitive, a primitive before a union).
 */
export type TypeView =
  | {
      readonly kind:
        | 'error'
        | 'any'
        | 'unknown'
        | 'never'
        | 'undefined'
        | 'null'
        | 'bigint'
        | 'boolean'
        | 'string'
        | 'number'
        | 'non-primitive'
        | 'unshaped'
        | 'object'
        | 'other';
    }
  | { readonly kind: 'string-literal'; readonly value: string }
  | { readonly kind: 'number-literal'; readonly value: number }
  | { readonly kind: 'boolean-literal'; readonly value: boolean }
  | { readonly kind: 'template'; readonly texts: readonly string[]; readonly parts: readonly EngineType[] }
  | { readonly kind: 'union' | 'intersection'; readonly members: readonly EngineType[] };
