/**
 * What the gate needs from our own contract at runtime: the name, the version field and
 * reading. Any `defineContract(...)` fits as is, with any input and output
 * types (the `Contract` class with the parameters `<unknown, never, unknown>`
 * did not accept a contract with a concrete input: `write` returns the input).
 */
export interface RuntimeReader {
  readonly name: string;
  readonly versionField: string | null;
  read(payload: unknown): unknown;
}
