/**
 * A git environment without interaction. A password prompt in CI would hang until the job
 * timeout, and locally until the check timeout:
 *
 * - `GIT_TERMINAL_PROMPT=0`: git does not ask in the terminal;
 * - `GIT_ASKPASS=''`: an empty string (not absence) in git turns off both
 *   `core.askPass` and `SSH_ASKPASS` for its own prompts;
 * - ssh asks by itself (key passphrase, unknown host) past git: if
 *   the caller did not set its own command (`GIT_SSH_COMMAND`/`GIT_SSH`), `ssh -o
 *   BatchMode=yes`, and `SSH_ASKPASS_REQUIRE=never`;
 * - `LC_ALL=C`: the git error text for the report does not depend on the locale.
 */
export function gitEnvironment(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const ownSsh = (base.GIT_SSH_COMMAND ?? '') !== '' || (base.GIT_SSH ?? '') !== '';
  return {
    ...base,
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: '',
    SSH_ASKPASS_REQUIRE: 'never',
    ...(ownSsh ? {} : { GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' }),
    LC_ALL: 'C',
  };
}
