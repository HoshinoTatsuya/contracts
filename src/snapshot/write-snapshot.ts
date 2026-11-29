import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { ContractDefinitionError } from '../errors/contract-definition.error';
import { buildCmdInvocation } from '../process/build-cmd-invocation';
import type { SnapshotDocument } from '../types/snapshot-document.type';
import type { SnapshotFormatter } from '../types/snapshot-formatter.type';
import { parseSnapshot } from './parse-snapshot';
import { serializeSnapshot } from './serialize-snapshot';
import { snapshotsEqual } from './snapshots-equal';

/**
 * Write the snapshot and run it through the repository formatter. The formatter
 * is looked up in `node_modules/.bin` from `cwd` upwards; not found or failed is a rejection:
 * a snapshot written past the formatter would diverge from the committed one at the very first
 * formatting of the tree. After formatting the snapshot is read again:
 * a formatter that changed the CONTENT is a rejection too. A formatter outside
 * `node_modules/.bin` (Yarn PnP, a global one, dprint/eslint with other
 * arguments) is given as a function `formatter: (file) => …`.
 */
export function writeSnapshot(
  file: string,
  document: SnapshotDocument,
  options: { readonly formatter?: SnapshotFormatter; readonly cwd?: string } = {},
): void {
  const path = resolve(options.cwd ?? process.cwd(), file);
  if (existsSync(path) && statSync(path).isDirectory()) {
    throw new ContractDefinitionError(
      'snapshot',
      file,
      'the snapshot path is a directory; specify a file (contracts.snapshot.json)',
    );
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, serializeSnapshot(document));
  const formatter = options.formatter ?? 'none';
  if (typeof formatter === 'function') {
    formatter(path);
  } else if (formatter !== 'none') {
    let directory = resolve(options.cwd ?? process.cwd());
    let binary: string | undefined;
    for (;;) {
      const candidate = join(
        directory,
        'node_modules',
        '.bin',
        process.platform === 'win32' ? `${formatter}.cmd` : formatter,
      );
      if (existsSync(candidate)) {
        binary = candidate;
        break;
      }
      const parent = dirname(directory);
      if (parent === directory) {
        break;
      }
      directory = parent;
    }
    if (binary === undefined) {
      throw new ContractDefinitionError(
        'snapshot',
        file,
        `formatter ${formatter} is not found in node_modules/.bin`,
      );
    }
    const args = formatter === 'biome' ? ['format', '--write', path] : ['--write', path];
    // On Windows a `.cmd` runs only through cmd.exe; the line is assembled by the package, not by `shell: true` (DEP0190).
    const windows = process.platform === 'win32';
    const invocation = windows ? buildCmdInvocation(binary, args) : { command: binary, args };
    const run = spawnSync(invocation.command, [...invocation.args], {
      cwd: directory,
      encoding: 'utf8',
      windowsVerbatimArguments: windows,
    });
    if (run.error !== undefined) {
      throw new ContractDefinitionError(
        'snapshot',
        file,
        `formatter ${formatter} did not start: ${run.error.message}`,
      );
    }
    if (run.status !== 0) {
      throw new ContractDefinitionError(
        'snapshot',
        file,
        `formatter ${formatter} exited ${run.status === null ? `with signal ${String(run.signal)}` : `with code ${run.status}`}: ${(run.stderr || run.stdout || '').trim()}`,
      );
    }
  }
  let written: string;
  try {
    written = readFileSync(path, 'utf8');
  } catch (error) {
    throw new ContractDefinitionError(
      'snapshot',
      file,
      `the snapshot cannot be read after the formatter: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!snapshotsEqual(parseSnapshot(written, path), document)) {
    throw new ContractDefinitionError('snapshot', file, 'the formatter changed the snapshot content');
  }
}
