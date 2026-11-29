import type { PayloadIssue } from '../types/payload-issue.type';
import { describeThrown } from './describe-thrown';
import { issuePath } from './issue-path';

/**
 * A synchronous Standard Schema parse with an outcome that cannot be confused.
 *
 * zod 4's `~standard.validate` catches a synchronous schema exception (`JSON.parse`
 * in `transform`, `new URL` in `refine`, a discriminator through `lazy`) and goes
 * into an asynchronous parse: instead of an exception a REJECTED Promise is returned.
 * A rejection thrown past it left the Promise without a handler, and the process
 * crashed with code 1 even though the caller caught the error. So:
 *
 * - any Promise from `validate` gets a handler (the rejection is not
 *   "unhandled");
 * - the reason is established synchronously by a repeated `_zod.run` parse in
 *   synchronous mode: a schema exception is `threw` with the exception itself,
 *   real asynchrony (`async refine`) is `async`;
 * - a schema without `_zod.run` (not zod) and a Promise from `validate` are `async`: what is
 *   inside cannot be learned synchronously, and "parsed" cannot be said.
 */
export function validateStandard(
  schema: unknown,
  value: unknown,
):
  | { readonly kind: 'value'; readonly value: unknown }
  | { readonly kind: 'issues'; readonly issues: ReadonlyArray<PayloadIssue & { readonly head?: string }> }
  | { readonly kind: 'threw'; readonly error: unknown }
  | { readonly kind: 'async' } {
  const thenable = (candidate: unknown): candidate is PromiseLike<unknown> =>
    (typeof candidate === 'object' || typeof candidate === 'function') &&
    candidate !== null &&
    typeof (candidate as { then?: unknown }).then === 'function';
  const silence = (pending: PromiseLike<unknown>): void => {
    // A handler for both outcomes: the rejection is no longer "unhandled", the result is not needed.
    pending.then(
      () => undefined,
      () => undefined,
    );
  };
  const validate = (schema as { '~standard'?: { validate?: unknown } } | null)?.['~standard']?.validate;
  if (typeof validate !== 'function') {
    return {
      kind: 'threw',
      error: new TypeError('the schema has no ~standard.validate (not a Standard Schema)'),
    };
  }
  let result: unknown;
  try {
    result = (validate as (input: unknown) => unknown).call(
      (schema as { '~standard': unknown })['~standard'],
      value,
    );
  } catch (error) {
    return { kind: 'threw', error };
  }
  if (thenable(result)) {
    silence(result);
    const internals = (schema as { _zod?: { run?: unknown } } | null)?._zod;
    if (typeof internals?.run !== 'function') {
      return { kind: 'async' };
    }
    try {
      const again = (internals.run as (payload: unknown, context: unknown) => unknown).call(
        internals,
        { value, issues: [] },
        { async: false },
      );
      if (thenable(again)) {
        silence(again);
      }
      return { kind: 'async' };
    } catch (error) {
      // Reading what was thrown (a message getter, constructor) may throw itself; then it is a schema exception, not async.
      let asyncOnly = false;
      try {
        const message = error instanceof Error ? error.message : '';
        asyncOnly =
          (error as { constructor?: { name?: unknown } } | null)?.constructor?.name === '$ZodAsyncError' ||
          (typeof message === 'string' && /Encountered Promise during synchronous parse/.test(message));
      } catch {
        asyncOnly = false;
      }
      return asyncOnly ? { kind: 'async' } : { kind: 'threw', error };
    }
  }
  const outcome = (result ?? {}) as {
    value?: unknown;
    issues?: ReadonlyArray<{ message?: unknown; path?: ReadonlyArray<PropertyKey | { key: PropertyKey }> }>;
  };
  if (outcome.issues !== undefined) {
    return {
      kind: 'issues',
      issues: outcome.issues.map((issue) => {
        const first = issue.path?.[0];
        const head = typeof first === 'object' && first !== null ? first.key : first;
        return {
          path: issuePath(issue.path),
          message: describeThrown(issue.message ?? 'rejected by the schema'),
          ...(head === undefined ? {} : { head: describeThrown(head) }),
        };
      }),
    };
  }
  return { kind: 'value', value: outcome.value };
}
