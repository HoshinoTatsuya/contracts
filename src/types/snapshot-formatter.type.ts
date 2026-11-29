/**
 * The formatter the written snapshot is run through: the same one that
 * formats the repository (otherwise the next `biome format --write` over all
 * files would rewrite the snapshot, and the committed text would diverge from the generator).
 * `none` means no formatter; a function is a custom one: it gets the path of the written file.
 */
export type SnapshotFormatter = 'none' | 'biome' | 'prettier' | ((file: string) => void);
