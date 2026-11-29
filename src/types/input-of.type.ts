/** The data type at the input of a Zod 4 schema (`z.input`): what the writer puts. */
export type InputOf<S> = S extends { readonly _zod: { readonly input: infer I } } ? I : unknown;
