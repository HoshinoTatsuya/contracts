import { deepFreeze } from '../deep-freeze';

/**
 * Environment variables that tie a git process to ONE repository. Every git call of the library works
 * on a repository it names itself (`git -C <repo>`, a fresh `git init` in a temporary directory), so
 * these are never the caller's to pass on.
 *
 * Why: inside a git hook git exports them. A hook run from a worktree carries
 * `GIT_DIR=<repo>/.git/worktrees/<name>`; with it inherited, `git init` in the temporary directory of a
 * `clone` source re-initialised the developer's repository instead (`core.bare=true`: every later
 * command there failed with "must be run in a work tree"), the fetch went into that repository, and
 * `git -C <repo> show` of a `git` source read the hook's repository, not `<repo>` (`GIT_DIR` wins over `-C`).
 */
export const GIT_REPOSITORY_ENV = {
  /**
   * `git rev-parse --local-env-vars` of git 2.50.1, verbatim and in its order. Hard-coded, not asked
   * at run time: the list must not depend on the git found first in PATH. A spec compares it with the
   * installed git, so a newer git that adds a variable fails the suite instead of leaking it.
   */
  LOCAL: [
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_CONFIG',
    'GIT_CONFIG_PARAMETERS',
    'GIT_CONFIG_COUNT',
    'GIT_OBJECT_DIRECTORY',
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_IMPLICIT_WORK_TREE',
    'GIT_GRAFT_FILE',
    'GIT_INDEX_FILE',
    'GIT_NO_REPLACE_OBJECTS',
    'GIT_REPLACE_REF_BASE',
    'GIT_PREFIX',
    'GIT_SHALLOW_FILE',
    'GIT_COMMON_DIR',
  ],
  /**
   * Of `LOCAL`, the two that are kept: they carry `git -c` style configuration (`GIT_CONFIG_PARAMETERS`
   * from `git -c key=value`, `GIT_CONFIG_COUNT` with its `GIT_CONFIG_KEY_<n>`/`GIT_CONFIG_VALUE_<n>`
   * pairs, e.g. `protocol.version` or an auth header set by CI) and locate no repository. git itself
   * keeps exactly these two when it runs a command in another repository (`prepare_other_repo_env`,
   * used for submodules: `git -c a.b=c submodule foreach 'git config a.b'` prints `c`, while
   * `GIT_INDEX_FILE` is cleared there).
   */
  KEPT_CONFIG: ['GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT'],
} as const;

deepFreeze(GIT_REPOSITORY_ENV);
