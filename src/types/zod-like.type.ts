/**
 * What the library needs from a Zod 4 schema (`zod`, `zod/mini`, `zod/v4` from 3.25):
 * the `_zod.def` description for the shape snapshot and Standard Schema `~standard` for parsing.
 * The library does not import the zod package itself. The type is deliberately narrow: a detailed
 * shape of the `validate` result would diverge from the consumer's zod types with
 * `exactOptionalPropertyTypes`; the result is parsed at runtime.
 */
export interface ZodLike {
  readonly _zod: { readonly def: { readonly type: string } };
  readonly '~standard': { readonly validate: (value: unknown) => unknown };
}
