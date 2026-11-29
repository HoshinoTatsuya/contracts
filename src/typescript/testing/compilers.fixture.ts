/**
 * The compilers the parsing tables run on: the package `typescript`
 * (5.9) and the devDependencies aliases 6.0, 7.0 (latest) and 7.1 beta. The result
 * must match for all of them: one table of expectations for all versions.
 */
export const COMPILERS: ReadonlyArray<readonly [compiler: string, version: string]> = [
  ['typescript', '5.9'],
  ['typescript-6', '6.0'],
  ['typescript-7', '7.0'],
  ['typescript-7-1', '7.1'],
];
