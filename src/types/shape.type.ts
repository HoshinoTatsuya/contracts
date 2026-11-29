import type { FieldShape } from './field-shape.type';

/**
 * The canonical shape of a wire (JSON) value: what goes into the contract
 * snapshot. The INPUT is described: what the writer may put and what the reader
 * will accept.
 *
 * - `enum` is a set of wire strings: `z.enum`, `z.literal('x')`, a union of
 *   TypeScript string literals and string enums reduce to one kind,
 *   so a different spelling of the same set gives no divergence;
 * - `literal` is a number or a boolean value as a literal;
 * - `object.unknownKeys` is what the reader does with a field it does not know:
 *   `strip` silently drops it (`z.object`, a TypeScript interface), `reject`
 *   rejects the message (`z.strictObject`), `keep` keeps it (`z.looseObject`,
 *   `catchall`, an index signature; the type of extra fields is `rest`);
 * - `undefined` only outside an object field (an array element, a tuple member):
 *   for a field, optionality is the `optional` flag.
 *
 * - `opaque` is semantics that the shape does not fully express (`coerce`,
 *   `preprocess`, `transform`, `refine`, a check after `trim`, `catch`,
 *   `xor` with overlapping variants…). `upper` is a SUPERSET of what is accepted:
 *   outside it the reader surely rejects, the writer does not go beyond it;
 *   `lower` is a SUBSET that is surely accepted (absent means surely nothing).
 *   Comparison with such a reader proves compatibility only if the writer
 *   fits into `lower`; otherwise "not proven", not "compatible".
 *   `exact` means acceptance exactly as for `upper`, and the node changes only the OUTPUT
 *   (`default`, `trim`, `toLowerCase`): the acceptance comparison is exact, the mirror sees
 *   the difference. `semantics` means the node behaviour is fully described without user
 *   functions (default substitution, built-in normalization and the
 *   checks after it, `coerce` to a type): two nodes with the same
 *   `semantics`, `upper` and `lower` behave the same. The `reason` text is
 *   for humans and does not take part in the comparison.
 *
 * `codePoints` means the string length is counted in code points (zod 4.6+), not in
 * UTF-16 units (`'😀'` is 1 against 2): with the same `min`/`max`
 * sides on different zod minors accept different things.
 *
 * Constraints (`minLength`, `patterns` as `/…/flags` literals, `formats` as a format
 * name with parameters, `minimum`, `integer`…) are part of the shape: a reader
 * that became stricter than the writer will reject what the writer sends.
 */
export type Shape =
  | {
      readonly kind: 'string';
      readonly minLength?: number;
      readonly maxLength?: number;
      readonly patterns?: readonly string[];
      readonly formats?: readonly string[];
      readonly codePoints?: true;
    }
  | {
      readonly kind: 'number';
      readonly integer?: true;
      readonly minimum?: number;
      readonly exclusiveMinimum?: number;
      readonly maximum?: number;
      readonly exclusiveMaximum?: number;
      readonly multipleOf?: number;
    }
  | { readonly kind: 'boolean' }
  | { readonly kind: 'bigint' }
  | { readonly kind: 'date' }
  | { readonly kind: 'null' }
  | { readonly kind: 'undefined' }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'never' }
  | { readonly kind: 'enum'; readonly values: readonly string[] }
  | { readonly kind: 'literal'; readonly value: number | boolean }
  | { readonly kind: 'template'; readonly pattern: string }
  | {
      readonly kind: 'object';
      readonly fields: Readonly<Record<string, FieldShape>>;
      readonly unknownKeys: 'strip' | 'reject' | 'keep';
      readonly rest?: Shape;
    }
  | { readonly kind: 'record'; readonly key: Shape; readonly value: Shape }
  | {
      readonly kind: 'array';
      readonly element: Shape;
      readonly minItems?: number;
      readonly maxItems?: number;
    }
  | {
      readonly kind: 'tuple';
      readonly items: readonly Shape[];
      readonly rest?: Shape;
      /** How many members the tuple requires in practice, if not as many as follows from the optional trailing ones. */
      readonly minItems?: number;
    }
  | { readonly kind: 'union'; readonly options: readonly Shape[] }
  | {
      readonly kind: 'opaque';
      readonly reason: string;
      readonly upper: Shape;
      readonly lower?: Shape;
      readonly exact?: true;
      readonly semantics?: string;
    };
