import { shownValue } from '../runtime/shown-value';

/**
 * The version in the payload does not allow reading it: there is no version field (and no
 * previous version is set for old writers), the version is not parsed or the major is foreign.
 * A foreign major is a rejection, not "let us try": the shape across a major is incompatible by
 * definition, and tolerant reading would turn it into silent data corruption.
 */
export class ContractVersionError extends Error {
  public override readonly name = 'ContractVersionError';

  public constructor(
    public readonly contract: string,
    public readonly reason: 'missing' | 'malformed' | 'foreign-major',
    public readonly received: unknown,
    public readonly expected: string,
  ) {
    super(
      reason === 'missing'
        ? `${contract}: the payload has no contract version (expected ${expected})`
        : reason === 'malformed'
          ? `${contract}: the contract version is not parsed: ${shownValue(received)} (expected ${expected})`
          : `${contract}: version ${String(received)} is a foreign major, the reader understands ${expected}`,
    );
  }
}
