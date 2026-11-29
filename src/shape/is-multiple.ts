/**
 * Whether a number is a multiple of a step, without the binary fraction error: `0.3 % 0.1` in IEEE 754 is
 * not zero, although 0.3 is a multiple of 0.1. The quotient is compared with the nearest integer with
 * a tolerance of a few ulp.
 */
export function isMultiple(value: number, step: number): boolean {
  if (step === 0 || !Number.isFinite(value) || !Number.isFinite(step)) {
    return false;
  }
  const ratio = value / step;
  return Math.abs(ratio - Math.round(ratio)) <= Number.EPSILON * 8 * Math.max(1, Math.abs(ratio));
}
