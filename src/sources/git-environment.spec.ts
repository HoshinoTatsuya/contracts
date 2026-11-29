import { gitEnvironment } from './git-environment';

/** External processes without interaction and without a split command line. */
describe('git environment', () => {
  it('without a custom ssh command: BatchMode; git and ssh prompts are turned off', () => {
    const env = gitEnvironment({ PATH: '/bin', GIT_ASKPASS: '/usr/bin/gui-askpass' });
    expect({
      prompt: env.GIT_TERMINAL_PROMPT,
      askpass: env.GIT_ASKPASS,
      sshAskpass: env.SSH_ASKPASS_REQUIRE,
      ssh: env.GIT_SSH_COMMAND,
      path: env.PATH,
    }).toEqual({ prompt: '0', askpass: '', sshAskpass: 'never', ssh: 'ssh -o BatchMode=yes', path: '/bin' });
  });

  it('the caller custom ssh command is not replaced', () => {
    expect(gitEnvironment({ GIT_SSH_COMMAND: 'ssh -i key' }).GIT_SSH_COMMAND).toBe('ssh -i key');
    expect(gitEnvironment({ GIT_SSH: '/usr/bin/plink' }).GIT_SSH_COMMAND).toBeUndefined();
  });
});
