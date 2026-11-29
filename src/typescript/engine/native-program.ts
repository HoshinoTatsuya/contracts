import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';

import { ContractDefinitionError } from '../../errors/contract-definition.error';
import { TypeScriptCompilerError } from '../../errors/type-script-compiler.error';
import { describeThrown } from '../../runtime/describe-thrown';
import type { EngineProgram } from '../../types/engine-program.type';
import type { Native } from '../../types/native.type';
import type { TypeScriptCompiler } from '../../types/type-script-compiler.type';
import { missingMembers } from './missing-members';
import { nativeChecker } from './native-checker';
import { TYPE_SCRIPT_API } from './type-script-api.constant';

/**
 * A TypeScript 7 program: a compiler process and a project from a VIRTUAL
 * tsconfig that does not exist on disk (it is served by the 7.1 file system layer or
 * the 7.0 read callback). The virtual tsconfig extends `[defaults,
 * the project tsconfig]` (the project value wins over the default, as in 5.9/6.x)
 * and sets the required options and exactly the passed root files. It sits next to
 * the project tsconfig (or in the current directory): `@types` are looked up from its directory,
 * as in 5.9/6.x.
 *
 * A project tsconfig that cannot be read (no file, syntax) is a rejection with
 * the compiler text, as in 5.9/6.x; option errors are not (5.9/6.x do not fail
 * on them either).
 */
export function nativeProgram(
  modules: Native.Modules,
  compiler: TypeScriptCompiler,
  files: readonly string[],
  config: {
    readonly tsconfig: string | undefined;
    readonly defaults: Readonly<Record<string, unknown>> | undefined;
    readonly compilerOptions: Readonly<Record<string, unknown>>;
  },
): EngineProgram {
  const tsconfig = config.tsconfig === undefined ? undefined : resolve(config.tsconfig);
  const base = join(tsconfig === undefined ? process.cwd() : dirname(tsconfig), `.contracts-${randomUUID()}`);
  const virtual = `${base}.tsconfig.json`;
  const defaults = `${base}.defaults.json`;
  const parents = [
    ...(config.defaults === undefined ? [] : [defaults]),
    ...(tsconfig === undefined ? [] : [tsconfig]),
  ];
  const texts = new Map<string, string>([
    [
      virtual,
      JSON.stringify({
        ...(parents.length === 0 ? {} : { extends: parents }),
        compilerOptions: config.compilerOptions,
        files: files.map((file) => resolve(file)),
        include: [],
      }),
    ],
    ...(config.defaults === undefined
      ? []
      : [[defaults, JSON.stringify({ compilerOptions: config.defaults })] as const]),
  ]);
  const label = `typescript ${compiler.version} (${compiler.directory})`;
  let client: Native.Client;
  try {
    client =
      modules.dialect === 'create-snapshot'
        ? new modules.sync.API({ cwd: process.cwd() })
        : new modules.sync.API({
            cwd: process.cwd(),
            fs: {
              readFile: (file) => texts.get(file),
              fileExists: (file) => (texts.has(file) ? true : undefined),
            },
          });
  } catch (error) {
    throw new TypeScriptCompilerError(
      `${label}: the compiler process did not start: ${describeThrown(error)}`,
      {
        cause: error,
      },
    );
  }
  let snapshot: Native.Snapshot | undefined;
  let closed = false;
  const dispose = (): void => {
    if (!closed) {
      closed = true;
      try {
        snapshot?.dispose();
      } finally {
        client.close();
      }
    }
  };
  try {
    let project: Native.Project | undefined;
    if (modules.dialect === 'create-snapshot') {
      snapshot = client.createSnapshot?.({
        openProjects: [virtual],
        fileSystem: modules.fs?.createFileSystemLayer([...texts]),
      });
      project = snapshot?.getConfiguredProject?.(virtual);
    } else {
      snapshot = client.updateSnapshot?.({ openProjects: [virtual] });
      project = snapshot?.getProject?.(virtual);
    }
    if (project === undefined) {
      throw new TypeScriptCompilerError(`${label}: the project did not open`);
    }
    // Type objects are instances of a class the entry does not export: their shape is checked on the first type.
    const missing = missingMembers(
      project.checker.getStringType(),
      'Type',
      TYPE_SCRIPT_API.nativeType,
      'present',
    );
    if (missing.length > 0) {
      throw new TypeScriptCompilerError(
        `${label}: the API shape is not recognized: missing ${missing.join(', ')}`,
      );
    }
    if (tsconfig !== undefined) {
      // As readConfigFile in 5.9/6.x: the file cannot be read (5083) or JSON syntax (codes 1xxx in the file itself).
      const unreadable = project.program
        .getConfigFileParsingDiagnostics()
        .find(
          (diagnostic) =>
            (diagnostic.code === 5083 &&
              (diagnostic.text ?? diagnostic.messageText ?? '').includes(tsconfig)) ||
            (diagnostic.fileName === tsconfig && diagnostic.code >= 1000 && diagnostic.code < 2000),
        );
      if (unreadable !== undefined) {
        throw new ContractDefinitionError(
          'tsconfig',
          tsconfig,
          unreadable.text ?? unreadable.messageText ?? '',
        );
      }
    }
    const { program } = project;
    return {
      sourceFile: (file) => program.getSourceFile(resolve(file)),
      checker: nativeChecker(modules, project, compiler),
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
