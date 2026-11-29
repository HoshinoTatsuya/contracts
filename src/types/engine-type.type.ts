/**
 * A compiler type behind the adapter. The internals differ between TS 5.9/6.x and TS 7
 * (flags, union members, the literal value), so shared code touches a type
 * only through `EngineChecker`: the brand prevents accessing fields directly.
 */
export interface EngineType {
  readonly '#engineType': never;
}
