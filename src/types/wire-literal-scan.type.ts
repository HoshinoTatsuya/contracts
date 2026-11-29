/** The result of the wire literal search: how many files were looked at and where literals were found. */
export interface WireLiteralScan {
  readonly files: number;
  readonly hits: ReadonlyArray<{ readonly file: string; readonly line: number; readonly value: string }>;
}
