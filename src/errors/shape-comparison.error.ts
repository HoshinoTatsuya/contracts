/**
 * The comparison of two shapes cannot reach an answer: it went deeper than the ceiling
 * (`CONTRACT_FORMAT.MAX_COMPARE_DEPTH`). A real shape is finite and shallow,
 * so this is either a loop in the comparison itself or a shape nobody would
 * write by hand. A rejection, not "compatible" and not a stack overflow: "could not
 * compare" and "no violations" are different answers.
 */
export class ShapeComparisonError extends Error {
  public override readonly name = 'ShapeComparisonError';

  public constructor(
    public readonly contract: string,
    public readonly path: string,
    detail: string,
  ) {
    super(`${contract}${path === '' ? '' : ` (${path})`}: ${detail}`);
  }
}
