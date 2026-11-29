import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { defineContract } from '../runtime/define-contract';
import { createSnapshot } from '../snapshot/create-snapshot';
import { serializeSnapshot } from '../snapshot/serialize-snapshot';
import { runCli } from './run-cli';

/**
 * Every CLI command at each of its outcomes: the exit code and the line by which
 * the CI job explains it to a human. Invalid arguments give code 2, not "green".
 */
const root = mkdtempSync(join(tmpdir(), 'contracts-cli-commands-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const contract = (schema: z.ZodType, name = 'task') => defineContract({ name, version: '1.0.0', schema });
const write = (file: string, text: string): string => {
  writeFileSync(join(root, file), text);
  return file;
};
const cli = (...argv: string[]): { readonly code: number; readonly out: string; readonly err: string } => {
  let out = '';
  let err = '';
  const code = runCli(argv, {
    cwd: root,
    stdout: (text) => {
      out += text;
    },
    stderr: (text) => {
      err += text;
    },
  });
  return { code, out, err };
};

const writer = serializeSnapshot(createSnapshot({ writes: [contract(z.object({ id: z.string() }))] }));
const cjsModule = (document: string): string => `module.exports = { snapshot: () => (${document}) };\n`;

beforeAll(() => {
  write('w.json', writer);
  write('r-ok.json', serializeSnapshot(createSnapshot({ reads: [contract(z.object({ id: z.string() }))] })));
  write('r-bad.json', serializeSnapshot(createSnapshot({ reads: [contract(z.object({ id: z.number() }))] })));
  write('empty.json', serializeSnapshot(createSnapshot({})));
  write('mod.cjs', cjsModule(writer));
  write('mod-default.cjs', `module.exports = { default: ${writer} };\n`);
  write('mod-empty.cjs', cjsModule(serializeSnapshot(createSnapshot({}))));
  write('mod-none.cjs', 'module.exports = { other: 1 };\n');
  write('known-list.json', '[]');
  write(
    'known-stale.json',
    JSON.stringify({ 'task type-changed id': 'the reader moves to a number in the next release' }),
  );
  write('known-short.json', JSON.stringify({ 'task type-changed id': 'short' }));
});

describe('CLI: arguments', () => {
  it.each([
    [['snapshot', '--from', 'mod.cjs'], '--from and --out are required'],
    [['snapshot', '--out', 'x.json'], '--from and --out are required'],
    [['snapshot', '--from', 'mod.cjs', '--out', 'x.json', '--formatter', 'gofmt'], 'unknown formatter gofmt'],
    [['verify', '--from', 'mod.cjs'], '--from and --snapshot are required'],
    [['verify', '--snapshot', 'w.json'], '--from and --snapshot are required'],
    [['check', '--mine', 'w.json'], '--mine and --peer are required'],
    [['check', '--peer', 'w.json'], '--mine and --peer are required'],
    [['check', '--mine', 'w.json', '--peer', 'r-ok.json', '--mode', 'loose'], 'unknown mode loose'],
    [['check', '--mine', 'empty.json', '--peer', 'r-ok.json'], 'our own snapshot has no contracts'],
    [
      ['check', '--mine', 'w.json', '--peer', 'r-ok.json', '--known', 'nope.json'],
      'no known divergences file',
    ],
    [
      ['check', '--mine', 'w.json', '--peer', 'r-ok.json', '--known', 'known-list.json'],
      'not a "key → reason" dictionary',
    ],
    [['evolve', '--previous', 'w.json'], '--previous and --next are required'],
    [['evolve', '--next', 'w.json'], '--previous and --next are required'],
    [['record-deployed', '--ref', 'a'.repeat(40), '--snapshot-path', 's', '--out', 'o'], '--peer, --ref'],
    [['record-deployed', '--peer', 'p', '--snapshot-path', 's', '--out', 'o'], '--peer, --ref'],
    [['record-deployed', '--peer', 'p', '--ref', 'a'.repeat(40), '--out', 'o'], '--peer, --ref'],
    [['record-deployed', '--peer', 'p', '--ref', 'a'.repeat(40), '--snapshot-path', 's'], '--peer, --ref'],
    [['snapshot', '--from', 'mod-none.cjs', '--out', 'x.json'], 'exports neither snapshot nor default'],
  ] as const)('%j → code 2: %s', (argv, message) => {
    const outcome = cli(...argv);
    expect([outcome.code, outcome.err]).toEqual([2, expect.stringContaining(message)]);
    expect(outcome.err.startsWith('NOT CHECKED: ')).toBe(true);
  });

  it('an unknown command gives the usage and code 2', () => {
    const outcome = cli('publish');
    expect([outcome.code, outcome.err]).toEqual([2, expect.stringContaining('usage: contracts')]);
  });
});

describe('CLI: snapshot and verify', () => {
  it('snapshot writes the snapshot from the module; verify: up to date', () => {
    expect(cli('snapshot', '--from', 'mod.cjs', '--out', 'out.json')).toMatchObject({
      code: 0,
      out: 'snapshot written: out.json (1 contract(s))\n',
    });
    expect(readFileSync(join(root, 'out.json'), 'utf8')).toBe(writer);
    expect(cli('verify', '--from', 'mod-default.cjs', '--snapshot', 'out.json')).toMatchObject({
      code: 0,
      out: 'snapshot out.json is up to date (1 contract(s))\n',
    });
  });

  it('verify: no file gives 1; a stale snapshot gives 1 with the contract name; empty gives 1', () => {
    expect(cli('verify', '--from', 'mod.cjs', '--snapshot', 'missing.json')).toMatchObject({
      code: 1,
      out: '✗ no committed snapshot missing.json\n',
    });
    expect(cli('verify', '--from', 'mod.cjs', '--snapshot', 'r-ok.json')).toMatchObject({
      code: 1,
      out: '✗ snapshot r-ok.json is stale: task; rebuild it with `contracts snapshot`\n',
    });
    expect(cli('verify', '--from', 'mod-empty.cjs', '--snapshot', 'empty.json')).toMatchObject({
      code: 1,
      out: 'snapshot empty.json is up to date (0 contract(s))\n',
    });
    expect(existsSync(join(root, 'missing.json'))).toBe(false);
  });
});

describe('CLI: check, evolve, record-deployed', () => {
  it('compatible gives 0 and the title', () => {
    expect(cli('check', '--mine', 'w.json', '--peer', 'r-ok.json')).toMatchObject({
      code: 0,
      out: 'comparison with r-ok.json (compatible): compatible (0 note(s))\n',
    });
  });

  it('--json: the verdict and the known divergence lists', () => {
    const outcome = cli(
      'check',
      '--mine',
      'w.json',
      '--peer',
      'r-bad.json',
      '--json',
      '--known',
      'known-short.json',
    );
    expect(outcome.code).toBe(1);
    expect(JSON.parse(outcome.out)).toMatchObject({
      ok: true,
      violations: [],
      unproven: [],
      stale: [],
      unexplained: ['task type-changed id'],
    });
  });

  it('a stale and an unexplained known divergence give 1 and a line about each', () => {
    const stale = cli('check', '--mine', 'w.json', '--peer', 'r-ok.json', '--known', 'known-stale.json');
    expect([stale.code, stale.out]).toEqual([
      1,
      expect.stringContaining('✗ known divergence is stale: task type-changed id'),
    ]);
    const short = cli('check', '--mine', 'w.json', '--peer', 'r-bad.json', '--known', 'known-short.json');
    expect([short.code, short.out]).toEqual([
      1,
      expect.stringContaining('✗ known divergence without a reason: task type-changed id'),
    ]);
  });

  it('--only with spaces around the name selects the contract', () => {
    expect(cli('check', '--mine', 'w.json', '--peer', 'r-bad.json', '--only', ' task ').code).toBe(1);
  });

  it('evolve: the title and the code; --json', () => {
    expect(cli('evolve', '--previous', 'w.json', '--next', 'w.json')).toMatchObject({
      code: 0,
      out: 'change against w.json: compatible (0 note(s))\n',
    });
    expect(JSON.parse(cli('evolve', '--previous', 'w.json', '--next', 'w.json', '--json').out)).toMatchObject(
      { ok: true },
    );
  });

  it('record-deployed writes the record', () => {
    const ref = 'b'.repeat(40);
    expect(
      cli(
        'record-deployed',
        '--peer',
        'reader',
        '--ref',
        ref,
        '--snapshot-path',
        's.json',
        '--out',
        'd/rec.json',
      ),
    ).toMatchObject({
      code: 0,
      out: `written: reader is deployed at ${ref}\n`,
    });
    expect(JSON.parse(readFileSync(join(root, 'd', 'rec.json'), 'utf8'))).toMatchObject({
      peer: 'reader',
      ref,
    });
  });
});

describe('CLI: argument and report edges', () => {
  beforeAll(() => {
    write('known-null.json', 'null');
    write('known-string.json', '"x"');
    const two = (shape: z.ZodRawShape) =>
      serializeSnapshot(
        createSnapshot({ writes: [contract(z.object(shape), 'zeta'), contract(z.object(shape), 'alpha')] }),
      );
    write('mod-two.cjs', cjsModule(two({})));
    write('committed-two.json', two({ id: z.string() }));
  });

  it.each(['known-null.json', 'known-string.json'])(
    'known divergences %s are not a dictionary, code 2',
    (file) => {
      const { code, err } = cli('check', '--mine', 'r-ok.json', '--peer', 'w.json', '--known', file);
      expect(code).toBe(2);
      expect(err).toContain('known divergences are not a "key → reason" dictionary');
    },
  );

  it.each(['biome', 'prettier'])(
    'formatter %s is a valid name: the rejection is already about finding the formatter',
    (formatter) => {
      const { code, err } = cli('snapshot', '--from', 'mod.cjs', '--out', 'f.json', '--formatter', formatter);
      expect(code).toBe(2);
      expect(err).toContain(`formatter ${formatter} is not found in node_modules/.bin`);
    },
  );

  it('verify: names in alphabetical order, even if the committed file is not written in order', () => {
    const generated = JSON.parse(
      serializeSnapshot(createSnapshot({ writes: [contract(z.object({}), 'alpha')] })),
    ) as {
      format: string;
      contracts: Record<string, unknown>;
    };
    const zeta = JSON.parse(
      serializeSnapshot(createSnapshot({ writes: [contract(z.object({}), 'zeta')] })),
    ) as {
      contracts: Record<string, unknown>;
    };
    write('mod-alpha.cjs', cjsModule(JSON.stringify(generated)));
    // Only zeta in the committed one, only alpha in the built one: a union without sorting would give "zeta, alpha".
    write('committed-zeta.json', JSON.stringify({ format: generated.format, contracts: zeta.contracts }));
    const { code, out } = cli('verify', '--from', 'mod-alpha.cjs', '--snapshot', 'committed-zeta.json');
    expect(code).toBe(1);
    expect(out).toBe(
      '✗ snapshot committed-zeta.json is stale: alpha, zeta; rebuild it with `contracts snapshot`\n',
    );
  });

  it('verify: stale contracts by name, in order', () => {
    const { code, out } = cli('verify', '--from', 'mod-two.cjs', '--snapshot', 'committed-two.json');
    expect(code).toBe(1);
    expect(out).toBe(
      '✗ snapshot committed-two.json is stale: alpha, zeta; rebuild it with `contracts snapshot`\n',
    );
  });

  it('check --mode aligned and evolve --known are valid flags', () => {
    expect(cli('check', '--mine', 'r-ok.json', '--peer', 'w.json', '--mode', 'aligned').code).toBe(0);
    const evolve = cli('evolve', '--previous', 'w.json', '--next', 'w.json', '--known', 'known-stale.json');
    expect(evolve.code).toBe(1);
    expect(evolve.err).not.toContain('unknown flag');
  });
});
