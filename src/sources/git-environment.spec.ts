import { execFileSync } from 'node:child_process';

import { GIT_REPOSITORY_ENV } from '../constants/git-repository-env.constant';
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

  describe('the caller repository does not reach git (a git hook exports it)', () => {
    const local = GIT_REPOSITORY_ENV.LOCAL;
    const kept: readonly string[] = GIT_REPOSITORY_ENV.KEPT_CONFIG;
    const base: NodeJS.ProcessEnv = {
      ...Object.fromEntries(local.map((name) => [name, `/hook/${name}`])),
      GIT_CONFIG_KEY_0: 'protocol.version',
      GIT_CONFIG_VALUE_0: '0',
      GIT_SSH_COMMAND: 'ssh -i key',
      HOME: '/home/dev',
      PATH: '/bin',
    };

    it('the sample is the whole list, and every listed variable is set in the base', () => {
      expect(local).toHaveLength(15);
      expect(local).toEqual(
        expect.arrayContaining(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']),
      );
      expect(local.filter((name) => base[name] === undefined)).toEqual([]);
    });

    it('every repository variable is dropped, even when the base has all of them', () => {
      const env = gitEnvironment(base);
      const repositoryVariables = local.filter((name) => !kept.includes(name));
      expect(repositoryVariables).toHaveLength(13);
      expect(repositoryVariables.filter((name) => name in env)).toEqual([]);
    });

    it('git -c style configuration, the ssh command and unrelated variables are kept as they were', () => {
      const env = gitEnvironment(base);
      expect({
        params: env.GIT_CONFIG_PARAMETERS,
        count: env.GIT_CONFIG_COUNT,
        key: env.GIT_CONFIG_KEY_0,
        value: env.GIT_CONFIG_VALUE_0,
        ssh: env.GIT_SSH_COMMAND,
        home: env.HOME,
        path: env.PATH,
      }).toEqual({
        params: '/hook/GIT_CONFIG_PARAMETERS',
        count: '/hook/GIT_CONFIG_COUNT',
        key: 'protocol.version',
        value: '0',
        ssh: 'ssh -i key',
        home: '/home/dev',
        path: '/bin',
      });
    });

    it('the base is not modified', () => {
      const copy = { ...base };
      gitEnvironment(base);
      expect(base).toEqual(copy);
    });

    it('the hard-coded list covers every variable the installed git lists as local', () => {
      const listed = execFileSync('git', ['rev-parse', '--local-env-vars'], {
        encoding: 'utf8',
        env: gitEnvironment(process.env),
        timeout: 30_000,
      })
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
      expect(listed.length).toBeGreaterThan(10);
      expect(listed.filter((name) => !(local as readonly string[]).includes(name))).toEqual([]);
    });
  });
});
