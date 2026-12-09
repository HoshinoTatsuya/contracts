import { GIT_REPOSITORY_ENV } from '../constants/git-repository-env.constant';

/**
 * A git environment without interaction and without the caller's repository. A password prompt in
 * CI would hang until the job timeout, and locally until the check timeout:
 *
 * - `GIT_TERMINAL_PROMPT=0`: git does not ask in the terminal;
 * - `GIT_ASKPASS=''`: an empty string (not absence) in git turns off both
 *   `core.askPass` and `SSH_ASKPASS` for its own prompts;
 * - ssh asks by itself (key passphrase, unknown host) past git: if
 *   the caller did not set its own command (`GIT_SSH_COMMAND`/`GIT_SSH`), `ssh -o
 *   BatchMode=yes`, and `SSH_ASKPASS_REQUIRE=never`;
 * - `LC_ALL=C`: the git error text for the report does not depend on the locale.
 *
 * The variables that bind git to one repository (`GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`… —
 * `GIT_REPOSITORY_ENV`) are dropped: called from a git hook, the library would otherwise read and
 * write the hook's repository instead of the one it names. `git -c` style configuration is kept.
 */
export function gitEnvironment(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const kept: readonly string[] = GIT_REPOSITORY_ENV.KEPT_CONFIG;
  const dropped = new Set<string>(GIT_REPOSITORY_ENV.LOCAL.filter((name) => !kept.includes(name)));
  // Windows environment names are case-insensitive: `Git_Dir` there is `GIT_DIR`.
  const key = (name: string): string => (process.platform === 'win32' ? name.toUpperCase() : name);
  const ownSsh = (base.GIT_SSH_COMMAND ?? '') !== '' || (base.GIT_SSH ?? '') !== '';
  return {
    ...Object.fromEntries(Object.entries(base).filter(([name]) => !dropped.has(key(name)))),
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: '',
    SSH_ASKPASS_REQUIRE: 'never',
    ...(ownSsh ? {} : { GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' }),
    LC_ALL: 'C',
  };
}
