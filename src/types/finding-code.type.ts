import type { FINDING_CODE } from '../constants/finding-code.constant';

/** A finding code: `field-required-missing`, `wire-value-unknown`… */
export type FindingCode = (typeof FINDING_CODE)[keyof typeof FINDING_CODE];
