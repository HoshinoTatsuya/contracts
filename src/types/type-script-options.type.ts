/** How to build a TypeScript program. */
export interface TypeScriptOptions {
  /** The project tsconfig: path aliases, `moduleResolution`, `allowJs`, `target`. */
  readonly tsconfig?: string;
  /**
   * A compiler package name instead of `typescript`, for example the alias
   * `typescript-7` next to `typescript` 5.9 during a transition. Resolved from
   * the current process directory; without this field it is the `typescript` visible to
   * the package.
   */
  readonly compiler?: string;
}
