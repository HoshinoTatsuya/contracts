/**
 * A compiler symbol behind the adapter: in TS 7 symbol declarations are references to
 * nodes, not nodes, and the name is a field, not a method. Shared code touches a symbol only
 * through `EngineChecker`.
 */
export interface EngineSymbol {
  readonly '#engineSymbol': never;
}
