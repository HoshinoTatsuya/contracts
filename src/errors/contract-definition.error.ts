/**
 * The contract is described so that its shape cannot be taken unambiguously: a schema kind
 * that has no wire shape (a function, a promise, recursion), an unparsed
 * version, a wrong key builder. "Could not parse" is a rejection, not
 * a skip: otherwise the snapshot would silently lack part of the contract.
 */
export class ContractDefinitionError extends Error {
  public override readonly name = 'ContractDefinitionError';

  public constructor(
    public readonly contract: string,
    public readonly path: string,
    detail: string,
  ) {
    super(`${contract}${path === '' ? '' : ` (${path})`}: ${detail}`);
  }
}
