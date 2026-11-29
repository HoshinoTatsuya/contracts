/**
 * The read result: the parsed data, the writer version and the fields the reader
 * does not know. Unknown field paths have array indexes collapsed into `[]`,
 * no repeats and no more than `CONTRACT_FORMAT.MAX_UNKNOWN_PATHS`; how many paths
 * did not make it is `omittedUnknownFields`.
 */
export interface ReadResult<T> {
  readonly data: T;
  readonly version: string;
  readonly unknownFields: readonly string[];
  readonly omittedUnknownFields: number;
}
