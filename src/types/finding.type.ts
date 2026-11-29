import type { FindingCode } from './finding-code.type';

/**
 * A check finding: a violation or a note. `path` is the path to a field inside
 * the payload (`meta.httpCode`, `items[]`, `{kind=found}.payload`), an empty string is
 * the whole contract; for wire values it is `wire:<path>`.
 */
export interface Finding {
  readonly contract: string;
  readonly code: FindingCode;
  readonly path: string;
  readonly message: string;
}
