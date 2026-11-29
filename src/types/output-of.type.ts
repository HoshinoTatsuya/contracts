/** The data type after parsing by a Zod 4 schema (`z.output`). */
export type OutputOf<S> = S extends { readonly _zod: { readonly output: infer O } } ? O : unknown;
