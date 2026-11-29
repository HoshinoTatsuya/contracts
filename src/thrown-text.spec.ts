import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { runCli } from './cli/run-cli';
import { validateAgainstShape } from './compare/validate-against-shape';
import { ContractPayloadError } from './errors/contract-payload.error';
import { gateChecks } from './jest/gate-checks';
import { defineContract } from './runtime/define-contract';
import { createSnapshot } from './snapshot/create-snapshot';
import { serializeSnapshot } from './snapshot/serialize-snapshot';
import * as peerSnapshot from './sources/load-peer-snapshot';
import type { GateCheck } from './types/gate-check.type';
import type { Native } from './types/native.type';
import { nativeProgram } from './typescript/engine/native-program';
import { selectEngine } from './typescript/engine/select-engine';
import { wireFromValues } from './wire/wire-from-values';

/**
 * A value thrown by foreign code (an observer hook, a schema, a key builder, a snapshot
 * module, a gate reader, a compiler package) whose `String()`
 * or `message` read throws does not replace the original rejection with a TypeError: the rejection
 * path reaches its own error type with the reason text.
 */
const STRANGE = [
  ['without a prototype', (): unknown => Object.create(null), '[object Object]'],
  [
    'with a throwing toString',
    (): unknown => ({
      toString: () => {
        throw new Error('toString');
      },
    }),
    '[object Object]',
  ],
  [
    'with a throwing Symbol.toPrimitive',
    (): unknown => ({
      [Symbol.toPrimitive]: () => {
        throw new Error('toPrimitive');
      },
    }),
    '[object Object]',
  ],
  [
    'an error with a throwing message getter',
    (): unknown =>
      Object.defineProperty(new Error('original'), 'message', {
        get: () => {
          throw new Error('message getter');
        },
      }),
    '[object Error]',
  ],
] as const;

/** Modules throwing at the top level, one file per value: require caches the module. */
const STRANGE_MODULES = [
  ['without a prototype', 'throw Object.create(null);', '[object Object]'],
  ['with a throwing toString', "throw { toString() { throw new Error('toString'); } };", '[object Object]'],
  [
    'an error with a throwing message getter',
    "throw Object.defineProperty(new Error('x'), 'message', { get() { throw new Error('g'); } });",
    '[object Error]',
  ],
] as const;

/**
 * The outcome of an action as a string: "Class: message" of the rejection or "NO REJECTION". The
 * rejection itself does not go into the assertion: on the current code it could be the very
 * value that jest will not print.
 */
const outcome = (action: () => unknown): string => {
  try {
    action();
    return 'NO REJECTION';
  } catch (error) {
    try {
      return error instanceof Error ? `${error.constructor.name}: ${error.message}` : 'not an Error';
    } catch {
      return 'unreadable rejection';
    }
  }
};
const causeOf = (action: () => unknown): unknown => {
  try {
    action();
  } catch (error) {
    return (error as { cause?: unknown }).cause;
  }
  return undefined;
};

const schema = z.object({ id: z.string() });

let root = '';
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'contracts-thrown-text-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('contract runtime: a strange rejection of foreign code gives its own error type with a text', () => {
  it.each(STRANGE)(
    'the observer hook threw a value %s: reading does not fail, a warning with a text',
    (_l, make, text) => {
      const warn = jest.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
      const contract = defineContract({
        name: 'task',
        version: '1.0.0',
        schema,
        observer: {
          unknownFields: () => {
            throw make();
          },
        },
      });
      let data: unknown;
      expect(
        outcome(() => {
          data = contract.read({ id: 'a', contractVersion: '1.0.0', extra: 1 }).data;
        }),
      ).toBe('NO REJECTION');
      expect(data).toEqual({ id: 'a' });
      expect(warn.mock.calls).toEqual([
        [`the contract observer hook failed: ${text}`, 'ContractObserverWarning'],
      ]);
    },
  );

  it.each(STRANGE)(
    'a schema transform threw a value %s: ContractPayloadError with the reason',
    (_l, make, text) => {
      const thrown = make();
      const contract = defineContract({
        name: 'task',
        version: '1.0.0',
        schema: z.object({
          id: z.string().transform(() => {
            throw thrown;
          }),
        }),
      });
      const read = (): unknown => contract.read({ id: 'a', contractVersion: '1.0.0' });
      expect(outcome(read)).toBe(
        `ContractPayloadError: task: the payload does not match the contract: (root): the schema threw an exception: ${text}`,
      );
      expect(causeOf(read) === thrown).toBe(true);
    },
  );

  it.each(STRANGE)(
    'a payload toJSON threw a value %s: the write is rejected with the reason',
    (_l, make, text) => {
      const contract = defineContract({ name: 'task', version: '1.0.0', schema });
      const payload = {
        id: 'a',
        toJSON: () => {
          throw make();
        },
      };
      expect(outcome(() => contract.write(payload))).toBe(
        `ContractPayloadError: task: the payload does not match the contract: (root): the payload is not carried by JSON: ${text}`,
      );
    },
  );

  it.each(STRANGE)(
    'a schema issue: the message and a path segment are a value %s: ContractPayloadError',
    (_l, make, text) => {
      const contract = defineContract({
        name: 'task',
        version: '1.0.0',
        schema: z.object({ id: z.string() }).superRefine((_value, context) => {
          context.addIssue({
            code: 'custom',
            message: make() as string,
            path: [{ key: make() } as unknown as PropertyKey],
          });
        }),
      });
      let issues: unknown;
      expect(
        outcome(() => {
          try {
            contract.read({ id: 'a', contractVersion: '1.0.0' });
          } catch (error) {
            if (error instanceof ContractPayloadError) {
              issues = error.issues;
            }
            throw error;
          }
        }),
      ).toBe(`ContractPayloadError: task: the payload does not match the contract: ${text}: ${text}`);
      expect(issues).toEqual([{ path: text, message: text, head: text }]);
    },
  );

  it('a BigInt version in the payload is a ContractVersionError "not parsed", not a serialization TypeError', () => {
    const contract = defineContract({ name: 'task', version: '1.0.0', schema });
    expect(outcome(() => contract.read({ id: 'a', contractVersion: 10n }))).toBe(
      'ContractVersionError: task: the contract version is not parsed: 10 (expected 1.0.0)',
    );
  });
});

describe('snapshot and wire: a strange rejection gives a ContractDefinitionError with a text', () => {
  it.each(STRANGE)('the source snapshot() threw a value %s', (_l, make, text) => {
    expect(
      outcome(() =>
        createSnapshot({
          writes: [
            {
              name: 'task',
              snapshot: () => {
                throw make();
              },
            },
          ],
        }),
      ),
    ).toBe(`ContractDefinitionError: task: the snapshot entry (role writer) is not assembled: ${text}`);
  });

  it.each(STRANGE)('the key builder threw a value %s', (_l, make, text) => {
    expect(
      outcome(() =>
        wireFromValues({
          lock: (_id: string) => {
            throw make();
          },
        }),
      ),
    ).toBe(
      `ContractDefinitionError: contract (wire:lock): the key builder failed on the substitutions \${0}…: ${text}; it computes from the argument instead of assembling a string`,
    );
  });
});

describe('validateAgainstShape: a value that JSON does not show is an issue with a text', () => {
  const cyclic = (): unknown => {
    const value: Record<string, unknown> = {};
    value.self = value;
    return value;
  };
  const values: ReadonlyArray<readonly [string, () => unknown]> = [
    ['with a cycle', cyclic],
    ...STRANGE.map(([label, make]): readonly [string, () => unknown] => [
      `toJSON throws a value ${label}`,
      () => ({
        toJSON: () => {
          throw make();
        },
      }),
    ]),
  ];
  it.each(values)('%s gives "expected string, got [object Object]"', (_l, make) => {
    let issues: unknown;
    expect(
      outcome(() => {
        issues = validateAgainstShape(make(), { kind: 'string' });
      }),
    ).toBe('NO REJECTION');
    expect(issues).toEqual([
      { path: '', message: expect.stringMatching(/^expected .+, got \[object Object\]$/) },
    ]);
  });
});

describe('gate: a strange rejection of a reader and a source makes the check red with a text', () => {
  const options = () => ({
    root,
    snapshot: () => createSnapshot({ reads: [defineContract({ name: 'task', version: '1.0.0', schema })] }),
    committed: 'contracts.snapshot.json',
    minContracts: 1,
  });
  const runOf = (checks: readonly GateCheck[], part: string): string => {
    const check = checks.find((candidate) => candidate.name.includes(part));
    return check === undefined ? 'no check' : outcome(() => check.run());
  };

  it.each(STRANGE)(
    'the reader read threw a value %s on an example: a violation with the reason',
    (_l, make, text) => {
      writeFileSync(
        join(root, 'peer.json'),
        serializeSnapshot(
          createSnapshot({
            writes: [defineContract({ name: 'task', version: '1.0.0', schema, examples: [{ id: 'a' }] })],
          }),
        ),
      );
      const { checks } = gateChecks({
        ...options(),
        peers: [{ name: 'producer', source: { kind: 'file', path: 'peer.json' } }],
        runtime: [
          {
            name: 'task',
            versionField: 'contractVersion',
            read: () => {
              throw make();
            },
          },
        ],
      });
      expect(runOf(checks, 'violations')).toBe(
        `Error: producer: compatibility (compatible): 1 violation(s):\n  task example-rejected examples[0] — writer producer → reader here: the reader schema rejected example #1: ${text}`,
      );
    },
  );

  // The gate passes an error (Error) as is: only a non-Error is wrapped.
  it.each(STRANGE.slice(0, 3))(
    'obtaining the other side snapshot threw a value %s: "not obtained" with a text',
    (_l, make, text) => {
      jest.spyOn(peerSnapshot, 'loadPeerSnapshot').mockImplementation(() => {
        throw make();
      });
      const { checks } = gateChecks({
        ...options(),
        peers: [{ name: 'producer', source: { kind: 'file', path: 'peer.json' } }],
      });
      expect(runOf(checks, "the other side's snapshot is obtained")).toBe(`Error: ${text}`);
    },
  );
});

describe('CLI: the snapshot module threw a strange value: "NOT CHECKED" and code 2', () => {
  it.each(STRANGE_MODULES.map(([label, source, text], index) => [label, source, text, index] as const))(
    'throw %s',
    (_l, source, text, index) => {
      const file = join(root, `snapshot-${index}.js`);
      writeFileSync(file, `${source}\n`);
      let out = '';
      let code: number | undefined;
      expect(
        outcome(() => {
          code = runCli(['snapshot', '--from', file, '--out', join(root, 'out.json')], {
            cwd: root,
            stdout: (chunk) => {
              out += chunk;
            },
            stderr: (chunk) => {
              out += chunk;
            },
          });
        }),
      ).toBe('NO REJECTION');
      expect({ code, out }).toEqual({ code: 2, out: `NOT CHECKED: ${text}\n` });
    },
  );
});

describe('the compiler package threw a strange value: TypeScriptCompilerError with a text', () => {
  it.each([
    ...STRANGE,
    ['null', (): unknown => null, 'null'] as const,
    [
      'with a throwing code getter',
      (): unknown => ({
        get code(): never {
          throw new Error('code');
        },
      }),
      '[object Object]',
    ] as const,
  ])('the sync entry threw %s on load: "did not load"', (_l, make, text) => {
    const thrown = make();
    const select = (): unknown =>
      selectEngine(
        'typescript',
        (id) => {
          if (id === 'typescript') {
            return { version: '7.9.0' };
          }
          throw thrown;
        },
        { version: '7.9.0', directory: '/pkg' },
      );
    expect(outcome(select)).toBe(
      `TypeScriptCompilerError: typescript 7.9.0 (/pkg): entry typescript/sync did not load: ${text}`,
    );
    expect(causeOf(select) === thrown).toBe(true);
  });

  it.each(STRANGE)('the compiler process threw %s on start: "did not start"', (_l, make, text) => {
    const thrown = make();
    const modules = {
      dialect: 'create-snapshot',
      sync: {
        API: function API() {
          throw thrown;
        },
      },
    } as unknown as Native.Modules;
    const start = (): unknown =>
      nativeProgram(modules, { version: '7.9.0', api: 'native', directory: '/pkg' }, [], {
        tsconfig: undefined,
        defaults: undefined,
        compilerOptions: {},
      });
    expect(outcome(start)).toBe(
      `TypeScriptCompilerError: typescript 7.9.0 (/pkg): the compiler process did not start: ${text}`,
    );
    expect(causeOf(start) === thrown).toBe(true);
  });
});
