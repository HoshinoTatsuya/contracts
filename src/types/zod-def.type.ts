/** A Zod 4 schema node description (`_zod.def`): the kind and its fields. */
export type ZodDef = Record<string, unknown> & { readonly type: string };
