import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

/**
 * A script in a SEPARATE node process against the package SOURCE (TypeScript
 * is transpiled on the fly), not the built dist: otherwise a source edit would not be
 * checked by anything before the build. Needed where the outcome is the fate of the process:
 * an unhandled Promise rejection crashes the process with code 1 even though the caller
 * caught the error; inside the jest process this is not visible.
 *
 * The script has `lib` (the package root) and `z` (the package zod). The ceiling is
 * 30 s: a hang fails as a test instead of holding the run.
 */
export function runSource(script: string): {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
} {
  const source = join(__dirname, '..');
  const preamble = `
const ts = require(${JSON.stringify(require.resolve('typescript'))});
const fs = require('node:fs');
require.extensions['.ts'] = (module, file) => {
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    fileName: file,
  }).outputText;
  module._compile(output, file);
};
const lib = require(${JSON.stringify(join(source, 'index.ts'))});
const { z } = require(${JSON.stringify(require.resolve('zod'))});
`;
  const run = spawnSync(process.execPath, ['-e', `${preamble}\n${script}`], {
    encoding: 'utf8',
    timeout: 30_000,
  });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}
