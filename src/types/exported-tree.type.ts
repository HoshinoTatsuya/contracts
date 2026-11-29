/** A revision tree in a temporary directory; `dispose()` removes it. */
export interface ExportedTree {
  readonly dir: string;
  dispose(): void;
}
