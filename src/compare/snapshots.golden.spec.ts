import type { Verdict } from '../types/verdict.type';
import { checkEvolution } from './check-evolution';
import { compareSnapshots } from './compare-snapshots';

/**
 * A "golden" table: the exact outcome (code, path, TEXT) for every case. The expectations were written
 * by a generator from the built package and read by eye; a change of behaviour or of a finding text
 * must change this table deliberately.
 */

interface Expected {
  readonly ok: boolean;
  readonly violations: readonly string[];
  readonly unproven: readonly string[];
  readonly notes: readonly string[];
}
const CASES: ReadonlyArray<readonly [string, () => Verdict, Expected]> = [
  [
    'a contract on one side only',
    () =>
      compareSnapshots(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        { format: 'contracts-snapshot/2', contracts: {} },
        {},
      ),
    {
      ok: false,
      violations: ['contract-missing  — the contract exists here, not on the other side'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'a contract on the other side only',
    () =>
      compareSnapshots(
        { format: 'contracts-snapshot/2', contracts: {} },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'reader',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {},
      ),
    {
      ok: false,
      violations: ['contract-missing  — the contract exists on the other side, not here'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'different majors',
    () =>
      compareSnapshots(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'reader',
              version: '2.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {},
      ),
    {
      ok: false,
      violations: [
        'major-mismatch  — major here 1.0.0, on the other side 2.0.0: the reader will reject every message',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'both sides only read',
    () =>
      compareSnapshots(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'reader',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'reader',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {},
      ),
    {
      ok: false,
      violations: [
        'roles-mismatch  — role here "reader", on the other side "reader": nobody writes what the other side reads',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'both write and read, the version field differs',
    () =>
      compareSnapshots(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'both',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'both',
              version: '1.0.0',
              versionField: 'v',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {},
      ),
    {
      ok: false,
      violations: [
        'version-field-mismatch  — writer here → reader on the other side: the writer version field is "contractVersion", the reader looks for "v": the reader will not find the version',
        'version-field-mismatch  — writer on the other side → reader here: the writer version field is "v", the reader looks for "contractVersion": the reader will not find the version',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'the other side writes without a version, legacyVersion here',
    () =>
      compareSnapshots(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'reader',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: '1.0.0',
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.0.0',
              versionField: null,
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {},
      ),
    {
      ok: true,
      violations: [],
      unproven: [],
      notes: [
        'version-field-mismatch  — writer on the other side → reader here: the writer version field is null, the reader looks for "contractVersion": the payload will be read as legacyVersion 1.0.0',
      ],
    },
  ],
  [
    'mirror: version, version field, legacyVersion, policy, shape, wire',
    () =>
      compareSnapshots(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: { q: { type: 'string', value: 'a' } },
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.1.0',
              versionField: 'v',
              legacyVersion: '1.0.0',
              extraFields: 'kept',
              shape: { kind: 'object', fields: {}, unknownKeys: 'strip' },
              wire: { q: { type: 'string', value: 'b' } },
              examples: [],
            },
          },
        },
        { mode: 'mirror' },
      ),
    {
      ok: false,
      violations: [
        'mirror-difference  — legacyVersion here null, on the other side "1.0.0"',
        'mirror-difference  — version here "1.0.0", on the other side "1.1.0"',
        'mirror-difference  — writer policy extraFields here "refused", on the other side "kept"',
        'mirror-difference a — "a": the field exists here, not on the other side',
        'version-field-mismatch  — version field here "contractVersion", on the other side "v"',
        'wire-constant-changed wire:q — wire values: wire "q": here "a", on the other side "b"',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'side labels',
    () =>
      compareSnapshots(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        { format: 'contracts-snapshot/2', contracts: {} },
        { labels: ['us', 'them'] },
      ),
    {
      ok: false,
      violations: ['contract-missing  — the contract exists us, not them'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'only with spaces selects the contract',
    () =>
      compareSnapshots(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
            n: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'reader',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: { kind: 'string' },
              wire: {},
              examples: [],
            },
          },
        },
        { only: [' m '] },
      ),
    {
      ok: false,
      violations: [
        'type-changed  — writer here → reader on the other side: root: the writer sends object {a, contractVersion}, the reader expects string',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'writer example against the reader shape',
    () =>
      compareSnapshots(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [{ a: 1 }],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'reader',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {},
      ),
    {
      ok: false,
      violations: [
        'example-rejected a — writer here → reader on the other side: the reader will not accept writer example #1: "a": expected string, got 1',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'the other side writes: example and shape',
    () =>
      compareSnapshots(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'reader',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'number' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [{ a: 'x' }],
            },
          },
        },
        {},
      ),
    {
      ok: false,
      violations: [
        'example-rejected a — writer on the other side → reader here: the reader will not accept writer example #1: "a": expected number, got "x"',
        'type-changed a — writer on the other side → reader here: "a": the writer sends string, the reader expects number',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'a new and a removed contract',
    () =>
      checkEvolution(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            old: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            fresh: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
      ),
    {
      ok: false,
      violations: [
        'contract-missing  — the contract is removed, but the other side may still be on the previous version',
      ],
      unproven: [],
      notes: ['contract-missing  — new contract'],
    },
  ],
  [
    'the version went down',
    () =>
      checkEvolution(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.2.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.1.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
      ),
    {
      ok: false,
      violations: ['version-decreased  — the version went down: 1.2.0 → 1.1.0'],
      unproven: [],
      notes: [],
    },
  ],
  [
    'the major is bumped',
    () =>
      checkEvolution(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '2.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: { kind: 'string' },
              wire: {},
              examples: [],
            },
          },
        },
      ),
    {
      ok: true,
      violations: [],
      unproven: [],
      notes: [
        'major-mismatch  — the major is bumped 1.0.0 → 2.0.0: readers of the previous major will reject the messages',
      ],
    },
  ],
  [
    'the version field changed without a major',
    () =>
      checkEvolution(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.1.0',
              versionField: 'v',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
      ),
    {
      ok: false,
      violations: [
        'version-field-mismatch  — the version field changed without a major: "contractVersion" → "v"',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'policy and legacyVersion changed without a version',
    () =>
      checkEvolution(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'kept',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
      ),
    {
      ok: false,
      violations: [
        'version-not-bumped  — the shape, wire values or policy changed, but the version is the same (1.0.0 → 1.0.0)',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'legacyVersion changed without a version',
    () =>
      checkEvolution(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'reader',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'reader',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: '1.0.0',
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
      ),
    {
      ok: false,
      violations: [
        'version-not-bumped  — the shape, wire values or policy changed, but the version is the same (1.0.0 → 1.0.0)',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'wire changed without a version',
    () =>
      checkEvolution(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: { q: { type: 'string', value: 'a' } },
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: { q: { type: 'string', value: 'b' } },
              examples: [],
            },
          },
        },
      ),
    {
      ok: false,
      violations: [
        'version-not-bumped  — the shape, wire values or policy changed, but the version is the same (1.0.0 → 1.0.0)',
        'wire-constant-changed wire:q — wire values: wire "q": in the new version "b", in the previous one "a"',
      ],
      unproven: [],
      notes: [],
    },
  ],
  [
    'both roles: a new required field and examples',
    () =>
      checkEvolution(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'both',
              version: '1.0.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [{ a: 'x' }],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'both',
              version: '1.1.0',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: {
                  a: { optional: false, shape: { kind: 'string' } },
                  b: { optional: false, shape: { kind: 'number' } },
                },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [{ a: 'x', b: 1 }],
            },
          },
        },
      ),
    {
      ok: false,
      violations: [
        'example-rejected b — writer in the previous version → reader in the new one: the reader will not accept writer example #1: "b": a required field is missing',
        'field-required-missing b — writer in the previous version → reader in the new one: "b": the reader requires the field, but the writer does not put it',
      ],
      unproven: [],
      notes: [
        'field-unread b — writer in the new version → reader in the previous one: "b": the writer puts a field that the reader does not know; it will be silently dropped',
      ],
    },
  ],
  [
    'the version does not parse: comparison as a string',
    () =>
      checkEvolution(
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: 'x',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: {
                kind: 'object',
                fields: { a: { optional: false, shape: { kind: 'string' } } },
                unknownKeys: 'strip',
              },
              wire: {},
              examples: [],
            },
          },
        },
        {
          format: 'contracts-snapshot/2',
          contracts: {
            m: {
              role: 'writer',
              version: 'x',
              versionField: 'contractVersion',
              legacyVersion: null,
              extraFields: 'refused',
              shape: { kind: 'string' },
              wire: {},
              examples: [],
            },
          },
        },
      ),
    {
      ok: false,
      violations: [
        'type-changed  — writer in the new version → reader in the previous one: root: the writer sends string, the reader expects object {a}',
        'version-not-bumped  — the shape, wire values or policy changed, but the version is the same (x → x)',
      ],
      unproven: [],
      notes: [],
    },
  ],
];

describe('compareSnapshots and checkEvolution: exact findings', () => {
  it.each(CASES)('%s', (_name, run, expected) => {
    const verdict = run();
    const line = (finding: { code: string; path: string; message: string }): string =>
      `${finding.code} ${finding.path} — ${finding.message}`;
    expect({
      ok: verdict.ok,
      violations: verdict.violations.map(line),
      unproven: verdict.unproven.map(line),
      notes: verdict.notes.map(line),
    }).toEqual(expected);
  });
});
