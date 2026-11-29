/**
 * Where to get the OTHER side's snapshot. Not obtained is a check rejection, not a skip.
 *
 * - `file`: a snapshot file or a directory with `contracts.snapshot.json`;
 * - `git`: `git show <ref>:<path>` in a local clone (the default branch as of
 *   the last fetch is `refs/remotes/origin/HEAD`, not the working tree);
 * - `clone`: `git fetch --depth 1 <url> <ref>` into a temporary directory;
 * - `deployed`: a record of the other side's deployed revision
 *   (`recordDeployed`) plus its repository (a local path or a URL).
 */
export type PeerSource =
  | { readonly kind: 'file'; readonly path: string }
  | { readonly kind: 'git'; readonly repo: string; readonly ref: string; readonly path: string }
  | { readonly kind: 'clone'; readonly url: string; readonly ref: string; readonly path: string }
  | { readonly kind: 'deployed'; readonly record: string; readonly repo: string };
