import type { PayloadIssue } from '../types/payload-issue.type';

/**
 * The payload did not pass the contract schema: a required field is missing, a wrong type,
 * a strict object got an extra field, the schema threw an exception on this payload
 * (then the exception is in `cause`). Every issue comes with a path to the field.
 */
export class ContractPayloadError extends Error {
  public override readonly name = 'ContractPayloadError';

  public constructor(
    public readonly contract: string,
    public readonly issues: readonly PayloadIssue[],
    options: { readonly cause?: unknown } = {},
  ) {
    super(
      `${contract}: the payload does not match the contract: ${issues
        .map((issue) => `${issue.path === '' ? '(root)' : issue.path}: ${issue.message}`)
        .join('; ')}`,
      'cause' in options ? { cause: options.cause } : undefined,
    );
  }
}
