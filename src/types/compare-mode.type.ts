/**
 * The mode of comparing two snapshots.
 *
 * - `compatible`: the sides are on DIFFERENT versions (a separate rollout): the writer
 *   may add optional fields, the reader reads tolerantly. A violation is
 *   only what the reader will reject or misunderstand;
 * - `aligned`: the sides must be on the same version, but the direction matters:
 *   the reader may be more lenient than the writer, not stricter, and the field sets must
 *   match (putting what is not read, or reading what is not put, is
 *   a violation);
 * - `mirror`: two copies of one contract must match by shape entirely.
 */
export type CompareMode = 'compatible' | 'aligned' | 'mirror';
