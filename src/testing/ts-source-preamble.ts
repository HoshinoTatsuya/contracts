/**
 * The start of a script for a SEPARATE node process that loads the package sources
 * (`.ts`) directly: TypeScript is transpiled on the fly by the compiler
 * from devDependencies. Needed where the outcome is visible only to the whole process,
 * for example a Node warning that is printed once per process.
 */
export const tsSourcePreamble = (): string => `
const __ts = require(${JSON.stringify(require.resolve('typescript'))});
const __fs = require('node:fs');
require.extensions['.ts'] = (module, file) => {
  const output = __ts.transpileModule(__fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: __ts.ModuleKind.CommonJS, target: __ts.ScriptTarget.ES2022, esModuleInterop: true },
    fileName: file,
  }).outputText;
  module._compile(output, file);
};
`;
