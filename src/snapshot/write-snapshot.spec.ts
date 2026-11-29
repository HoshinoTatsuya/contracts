import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { defineContract } from '../runtime/define-contract';
import { tsSourcePreamble } from '../testing/ts-source-preamble';
import { writeFakeCmdExe } from '../testing/write-fake-cmd-exe';
import { createSnapshot } from './create-snapshot';
import { serializeSnapshot } from './serialize-snapshot';
import { writeSnapshot } from './write-snapshot';

/**
 * A formatter by name, as a real process: fake `biome`/`prettier` in
 * `node_modules/.bin` record their launch directory and arguments, fail with
 * a code or a signal. Checked are the arguments of every formatter, the lookup of
 * `node_modules/.bin` up the tree, the exact text of every rejection. The Windows
 * branch (`.cmd` through cmd.exe) by replacing `process.platform` and with a fake
 * cmd.exe in `comspec`: it parses the line with the cmd.exe + MSVCRT model and
 * runs the wrapper (the same POSIX script) with the parsed argv.
 */
const posix = process.platform === 'win32' ? describe.skip : describe;
// The real path: the formatter sees the launch directory without symbolic links (/var → /private/var on macOS).
const root = realpathSync(mkdtempSync(join(tmpdir(), 'contracts-write-snapshot-')));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});
const document = createSnapshot({
  reads: [defineContract({ name: 'm', version: '1.0.0', schema: z.object({ id: z.string() }) })],
});
const outcome = (run: () => void): string => {
  try {
    run();
    return 'ok';
  } catch (error) {
    return error instanceof Error
      ? `${error.name}: ${error.message.split(root).join('<root>')}`
      : String(error);
  }
};
const fake = (project: string, name: string, body: string): void => {
  const bin = join(root, project, 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
};
// The launch directory and the arguments, line by line, into a file next to node_modules.
const RECORD = 'printf "%s\\n" "$PWD" "$@" > "$(dirname "$0")/../../$(basename "$0").args"';

posix('writeSnapshot: formatter by name', () => {
  it('biome is `format --write <path>`, prettier is `--write <path>`; launched from the directory with node_modules found up the tree', () => {
    fake('ok', 'biome', RECORD);
    fake('ok', 'prettier', RECORD);
    mkdirSync(join(root, 'ok', 'packages', 'app'), { recursive: true });
    const cwd = join(root, 'ok', 'packages', 'app');
    expect(outcome(() => writeSnapshot('s.json', document, { formatter: 'biome', cwd }))).toBe('ok');
    expect(outcome(() => writeSnapshot('s.json', document, { formatter: 'prettier', cwd }))).toBe('ok');
    const file = join(cwd, 's.json');
    const project = join(root, 'ok');
    expect(readFileSync(join(project, 'biome.args'), 'utf8').split('\n')).toEqual([
      project,
      'format',
      '--write',
      file,
      '',
    ]);
    expect(readFileSync(join(project, 'prettier.args'), 'utf8').split('\n')).toEqual([
      project,
      '--write',
      file,
      '',
    ]);
    expect(readFileSync(file, 'utf8')).toBe(serializeSnapshot(document));
  });

  it('without a formatter: only writing, even if there is node_modules/.bin nearby', () => {
    fake('plain', 'biome', 'exit 9');
    expect(outcome(() => writeSnapshot('s.json', document, { cwd: join(root, 'plain') }))).toBe('ok');
    expect(
      outcome(() => writeSnapshot('t.json', document, { cwd: join(root, 'plain'), formatter: 'none' })),
    ).toBe('ok');
  });

  it('the formatter failed with a code: a rejection with the code and its output', () => {
    fake('fail', 'prettier', 'echo "  broken  " >&2; exit 3');
    expect(
      outcome(() => writeSnapshot('s.json', document, { formatter: 'prettier', cwd: join(root, 'fail') })),
    ).toBe('ContractDefinitionError: snapshot (s.json): formatter prettier exited with code 3: broken');
    fake('quiet', 'prettier', 'echo "to stdout"; exit 4');
    expect(
      outcome(() => writeSnapshot('s.json', document, { formatter: 'prettier', cwd: join(root, 'quiet') })),
    ).toBe('ContractDefinitionError: snapshot (s.json): formatter prettier exited with code 4: to stdout');
    fake('silent', 'prettier', 'exit 5');
    expect(
      outcome(() => writeSnapshot('s.json', document, { formatter: 'prettier', cwd: join(root, 'silent') })),
    ).toBe('ContractDefinitionError: snapshot (s.json): formatter prettier exited with code 5: ');
  });

  it('the formatter was killed by a signal: a rejection with the signal name', () => {
    // The script ends itself; the library sends no signals.
    fake('signal', 'prettier', 'kill -TERM $$');
    expect(
      outcome(() => writeSnapshot('s.json', document, { formatter: 'prettier', cwd: join(root, 'signal') })),
    ).toBe('ContractDefinitionError: snapshot (s.json): formatter prettier exited with signal SIGTERM: ');
  });

  it('rejections are named by the snapshot and the path: a directory, no formatter, did not start, content changed', () => {
    mkdirSync(join(root, 'dir', 'snap.json'), { recursive: true });
    expect(outcome(() => writeSnapshot('snap.json', document, { cwd: join(root, 'dir') }))).toBe(
      'ContractDefinitionError: snapshot (snap.json): the snapshot path is a directory; specify a file (contracts.snapshot.json)',
    );
    expect(
      outcome(() => writeSnapshot('s.json', document, { cwd: join(root, 'dir'), formatter: 'biome' })),
    ).toMatch(
      /^ContractDefinitionError: snapshot \(s\.json\): formatter biome is not found in node_modules\/\.bin$/,
    );
    const bin = join(root, 'noexec', 'node_modules', '.bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'biome'), 'not executable');
    chmodSync(join(bin, 'biome'), 0o644);
    expect(
      outcome(() => writeSnapshot('s.json', document, { cwd: join(root, 'noexec'), formatter: 'biome' })),
    ).toMatch(/^ContractDefinitionError: snapshot \(s\.json\): formatter biome did not start: /);
    expect(
      outcome(() =>
        writeSnapshot('s.json', document, {
          cwd: join(root, 'dir'),
          formatter: (file) => writeFileSync(file, readFileSync(file, 'utf8').replace('"m"', '"n"')),
        }),
      ),
    ).toBe('ContractDefinitionError: snapshot (s.json): the formatter changed the snapshot content');
    expect(
      outcome(() =>
        writeSnapshot('gone.json', document, {
          cwd: join(root, 'dir'),
          formatter: (file) => rmSync(file),
        }),
      ),
    ).toMatch(
      /^ContractDefinitionError: snapshot \(gone\.json\): the snapshot cannot be read after the formatter: Error: ENOENT: no such file or directory/,
    );
  });
});

posix('writeSnapshot: formatter on Windows (.cmd through cmd.exe)', () => {
  const fakeCmd = writeFakeCmdExe(root);
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  const asWindows = (run: () => void): void => {
    const comspec = process.env.comspec;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    process.env.comspec = fakeCmd.path;
    try {
      run();
    } finally {
      if (platform !== undefined) {
        Object.defineProperty(process, 'platform', platform);
      }
      if (comspec === undefined) {
        delete process.env.comspec;
      } else {
        process.env.comspec = comspec;
      }
    }
  };

  it('the snapshot path and the project directory with %, ^, !, &, spaces and a quote reach the wrapper literally (before 0.3.1 a rejection)', () => {
    const project = 'win a&b %USERNAME% ^!(1)';
    fake(project, 'biome.cmd', RECORD);
    const file = 'snap %PATH% ^x "q".json';
    expect(
      outcome(() =>
        asWindows(() => writeSnapshot(file, document, { formatter: 'biome', cwd: join(root, project) })),
      ),
    ).toBe('ok');
    expect(fakeCmd.calls().at(-1)).toEqual({
      program: join(root, project, 'node_modules', '.bin', 'biome.cmd'),
      argv: ['format', '--write', join(root, project, file)],
    });
    expect(readFileSync(join(root, project, 'biome.cmd.args'), 'utf8').split('\n')).toEqual([
      join(root, project),
      'format',
      '--write',
      join(root, project, file),
      '',
    ]);
  });

  it('a line break in the path is a snapshot rejection before the formatter runs', () => {
    fake('win-nl', 'prettier.cmd', RECORD);
    const before = fakeCmd.calls().length;
    expect(
      outcome(() =>
        asWindows(() =>
          writeSnapshot('a\nb.json', document, { formatter: 'prettier', cwd: join(root, 'win-nl') }),
        ),
      ),
    ).toBe(
      `ContractDefinitionError: snapshot (<root>/win-nl/a\nb.json): a path with a line break cannot be passed to cmd.exe; rename it`,
    );
    expect(fakeCmd.calls()).toHaveLength(before);
  });

  /**
   * Node prints DEP0190 ONCE per process, and the jest process is shared by many
   * specs, so the run happens in a separate node process where `process.platform`
   * is replaced entirely (for Node itself too): with `shell: true` Node would assemble
   * the line itself and give it to the same fake cmd.exe.
   */
  const runAsWindowsProcess = (
    cwd: string,
    file: string,
  ): { readonly status: number | null; readonly warnings: string[]; readonly error: string | null } => {
    const script = `${tsSourcePreamble()}
const { writeSnapshot } = require(${JSON.stringify(join(__dirname, 'write-snapshot.ts'))});
const { parseSnapshot } = require(${JSON.stringify(join(__dirname, 'parse-snapshot.ts'))});
const document = parseSnapshot(${JSON.stringify(serializeSnapshot(document))}, 'document');
const warnings = [];
process.on('warning', (warning) => warnings.push(warning.code || warning.name));
Object.defineProperty(process, 'platform', { value: 'win32' });
process.env.comspec = ${JSON.stringify(fakeCmd.path)};
let error = null;
try {
  writeSnapshot(${JSON.stringify(file)}, document, { formatter: 'biome', cwd: ${JSON.stringify(cwd)} });
} catch (caught) {
  error = String(caught.message);
}
setImmediate(() => process.stdout.write(JSON.stringify({ warnings, error })));
`;
    const run = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 30_000 });
    const parsed = JSON.parse(run.stdout || '{"warnings":[],"error":"no output"}') as {
      warnings: string[];
      error: string | null;
    };
    return { status: run.status, ...parsed };
  };

  it('a separate process: not a single Node warning, including DEP0190; the arguments arrive', () => {
    fake('win-proc', 'biome.cmd', RECORD);
    const cwd = join(root, 'win-proc');
    expect(runAsWindowsProcess(cwd, 'with space.json')).toEqual({ status: 0, warnings: [], error: null });
    expect(fakeCmd.calls().at(-1)?.argv).toEqual(['format', '--write', join(cwd, 'with space.json')]);
  });

  it('a separate process: a path with %, ^, & and !: no warnings, the path is literal', () => {
    fake('win-proc2 %USERNAME% &^!', 'biome.cmd', RECORD);
    const cwd = join(root, 'win-proc2 %USERNAME% &^!');
    expect(runAsWindowsProcess(cwd, '%PATH% ^x.json')).toEqual({ status: 0, warnings: [], error: null });
    expect(fakeCmd.calls().at(-1)?.argv).toEqual(['format', '--write', join(cwd, '%PATH% ^x.json')]);
  });
});
