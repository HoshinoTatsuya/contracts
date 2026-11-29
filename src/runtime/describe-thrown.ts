/**
 * A thrown (or any foreign) value as a string for a rejection text that does not
 * throw itself. `named`: for an error "Name: message" (`SyntaxError: Unexpected
 * token`, not `[object Object]`), `message`: only the message; the rest is
 * like `String(value)`.
 *
 * `String()` on a value without a prototype (`Object.create(null)`), with a throwing
 * `toString` / `Symbol.toPrimitive`, as well as a throwing `message` getter, throws,
 * and in the branch that handles the rejection the original reason would be replaced by that
 * exception. Then it is `message` if that is a string, otherwise the object tag
 * (`[object Object]`).
 */
export function describeThrown(error: unknown, form: 'named' | 'message' = 'named'): string {
  try {
    if (error instanceof Error) {
      return form === 'message' ? String(error.message) : `${String(error.name)}: ${String(error.message)}`;
    }
    return String(error);
  } catch {
    let message: unknown;
    try {
      message = (error as { message?: unknown } | null | undefined)?.message;
    } catch {
      message = undefined;
    }
    if (typeof message === 'string') {
      return message;
    }
    try {
      return Object.prototype.toString.call(error);
    } catch {
      // A revoked Proxy throws even on the object tag.
      return '[value without text]';
    }
  }
}
