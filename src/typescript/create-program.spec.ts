import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TypeScriptCompilerError } from '../errors/type-script-compiler.error';
import type { TypeScriptProgram } from '../types/type-script-program.type';
import { createProgram } from './create-program';
import { findWireLiterals } from './find-wire-literals';
import { shapeFromTypeScript } from './shape-from-type-script';
import { COMPILERS } from './testing/compilers.fixture';
import { typeScriptContract } from './type-script-contract';
import { wireFromTypeScript } from './wire-from-type-script';

/**
 * The program life: in TS 7 a program is a compiler process, and every call
 * that built a program itself must stop it; a closed program is a rejection,
 * not a `TypeError` from the channel to a dead process. A process leak is visible
 * by the number of child processes of the jest worker, not by time.
 */
const dir = mkdtempSync(join(tmpdir(), 'contracts-create-program-'));
const file = join(dir, 'dto.ts');
writeFileSync(file, "export interface Dto { id: string }\nexport const Q = { a: 'q:a' } as const;\n");
writeFileSync(join(dir, 'use.ts'), "export const x = 'q:a';\n");
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * Live child processes of this worker; a stopped process does not go away instantly, so wait up to 2 s.
 * The wait is asynchronous: a finished child is reaped by the Node event loop (SIGCHLD → waitpid in libuv).
 * A synchronous wait blocks the loop, and on Linux the child hangs as a zombie that pgrep -P counts.
 */
const children = async (expected?: number): Promise<number> => {
  let count = -1;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    // Live children: a finished but not yet reaped one (a zombie, state Z) is not a process, and a count by it
    // floats depending on when the event loop managed to reap it. ps -A -o ppid=,stat= works on both Linux and macOS.
    const listed = spawnSync('ps', ['-A', '-o', 'ppid=,stat='], { encoding: 'utf8' }).stdout;
    count = listed
      .split('\n')
      .map((line) => line.trim().split(/\s+/))
      .filter(
        ([ppid, stat]) => Number(ppid) === process.pid && stat !== undefined && !stat.startsWith('Z'),
      ).length;
    if (expected === undefined || count === expected) {
      return count;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return count;
};

describe.each(COMPILERS)('TypeScript program: %s (%s)', (compiler, version) => {
  const native = version.startsWith('7.');

  it('in TS 7 a program is a process: createProgram adds one, dispose removes it; a repeated dispose does nothing', async () => {
    const before = await children();
    const program = createProgram([file], { compiler });
    expect(await children(before + (native ? 1 : 0))).toBe(before + (native ? 1 : 0));
    program.dispose();
    program.dispose();
    expect(await children(before)).toBe(before);
  });

  it('calls that built the program themselves leave no processes, also on a parse rejection', async () => {
    const before = await children();
    shapeFromTypeScript({ file, type: 'Dto', compiler });
    wireFromTypeScript({ file, names: ['Q'], compiler });
    expect(() => shapeFromTypeScript({ file, type: 'Missing', compiler })).toThrow(
      'the declaration is not found',
    );
    typeScriptContract({
      name: 'c',
      version: '1.0.0',
      file,
      type: 'Dto',
      wire: { file, names: ['Q'] },
      compiler,
    });
    expect(findWireLiterals({ root: dir, values: ['q:a'], declaredIn: ['dto.ts'], compiler })).toEqual({
      files: 1,
      hits: [{ file: 'use.ts', line: 1, value: 'q:a' }],
    });
    expect(await children(before)).toBe(before);
  });

  it('a closed program is a rejection with a reason, not a TypeError from the channel to the process', () => {
    const program = createProgram([file], { compiler });
    program.dispose();
    expect(() => shapeFromTypeScript({ file, type: 'Dto', program })).toThrow(
      new TypeScriptCompilerError('the TypeScript program is already closed (dispose)'),
    );
  });

  it('a string instead of options is the path to tsconfig, as before 0.3.0', () => {
    writeFileSync(join(dir, 'bad.json'), '{ "compilerOptions": ');
    expect(() => createProgram([file], join(dir, 'bad.json'))).toThrow(
      `tsconfig (${join(dir, 'bad.json')}): Expression expected.`,
    );
    expect(() => createProgram([file], { tsconfig: join(dir, 'missing.json'), compiler })).toThrow(
      `tsconfig (${join(dir, 'missing.json')}): Cannot read file '${join(dir, 'missing.json')}'.`,
    );
  });
});

describe('a program not from createProgram', () => {
  it('a fake with compiler and dispose is a rejection: compiler internals are taken only from our own programs', () => {
    const fake: TypeScriptProgram = {
      compiler: { version: '5.9.3', api: 'classic', directory: '/' },
      dispose: () => undefined,
    };
    expect(() => shapeFromTypeScript({ file, type: 'Dto', program: fake })).toThrow(TypeScriptCompilerError);
  });

  it('a compiler package by a name that does not exist is a "not found" rejection', () => {
    expect(() => createProgram([file], { compiler: 'typescript-nope' })).toThrow(
      /^package typescript-nope is not found from /,
    );
  });
});
