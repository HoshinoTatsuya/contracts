import { emulateCmdExe } from '../testing/emulate-cmd-exe';
import { buildCmdInvocation } from './build-cmd-invocation';

/**
 * The `.cmd` launch line is checked with the cmd.exe + MSVCRT model (`emulateCmdExe`,
 * stricter than the real one): the program and EVERY argument must arrive literally.
 * The controls below prove that the model tells a broken line from a correct one.
 */
describe('buildCmdInvocation: cmd.exe /d /s /c "<line>" for a .cmd wrapper', () => {
  const wrapper = 'C:\\Program Files (x86)\\A&B %USERPROFILE% ^!;\\node_modules\\.bin\\biome.cmd';
  const hostile = [
    'format',
    '--stdin-file-path=a b/c&d|e<f>g^h%PATH%i!j"k\'l(m)n,o;p=q*r?s`t[u]v',
    '%',
    '100%',
    '%%',
    'trailing\\',
    'back\\"slash',
    'C:\\dir with space\\',
    '',
    '"',
    '^',
  ];

  it('the program and every argument (spaces, quotes, %, ^, &, !, slashes, empty) arrive literally', () => {
    const invocation = buildCmdInvocation(wrapper, hostile, 'C:\\Windows\\system32\\cmd.exe');
    expect(invocation.command).toBe('C:\\Windows\\system32\\cmd.exe');
    expect(emulateCmdExe(invocation.args)).toEqual({ program: wrapper, argv: hostile });
  });

  it.each(hostile.map((arg) => [arg]))('one at a time: %j', (arg) => {
    expect(emulateCmdExe(buildCmdInvocation(wrapper, [arg], 'cmd.exe').args).argv).toEqual([arg]);
  });

  it('comspec by default comes from the environment, otherwise cmd.exe', () => {
    const saved = process.env.comspec;
    try {
      process.env.comspec = 'D:\\cmd.exe';
      expect(buildCmdInvocation('a.cmd', []).command).toBe('D:\\cmd.exe');
      delete process.env.comspec;
      expect(buildCmdInvocation('a.cmd', []).command).toBe('cmd.exe');
    } finally {
      if (saved === undefined) {
        delete process.env.comspec;
      } else {
        process.env.comspec = saved;
      }
    }
  });

  it('a wrapper path with a quote or a line break is a rejection before launch', () => {
    expect(() => buildCmdInvocation('a"b.cmd', [])).toThrow(/cmd\.exe/);
    expect(() => buildCmdInvocation('a\nb.cmd', [])).toThrow(/cmd\.exe/);
  });

  describe('cmd.exe model controls: a broken line is a rejection or a distortion', () => {
    // This is how Node glued it with shell: true and quoted arguments.
    it('%VAR% in quotes would expand', () => {
      expect(() => emulateCmdExe(['/d', '/s', '/c', '""x.cmd" "%PATH%""'])).toThrow(/would expand/);
    });

    it('& outside quotes splits the command', () => {
      expect(() => emulateCmdExe(['/d', '/s', '/c', '"x.cmd a & b"'])).toThrow(/would split/);
    });

    it('a .cmd wrapper strips ^ twice: a singly escaped ^ is lost', () => {
      expect(emulateCmdExe(['/d', '/s', '/c', '"x.cmd ^^^"a^ b^^^" c^^d"']).argv).toEqual(['a b', 'cd']);
    });

    it('MSVCRT: \\" is a quote, \\\\" is a slash and a quote boundary', () => {
      expect(emulateCmdExe(['/d', '/s', '/c', '"x.exe "a\\"b" "c\\\\" d"']).argv).toEqual([
        'a"b',
        'c\\',
        'd',
      ]);
    });

    it('not /d /s /c "<line>" is a rejection', () => {
      expect(() => emulateCmdExe(['/c', 'x.cmd'])).toThrow(/expects/);
    });
  });
});
