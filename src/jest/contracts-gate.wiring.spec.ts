import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { defineContract } from '../runtime/define-contract';
import { createSnapshot } from '../snapshot/create-snapshot';
import { contractsGate } from './contracts-gate';

/**
 * Registering the gate in the spec process: instead of jest `describe`/`it` a
 * registrar recording the calls is passed (this is also how the gate connects to vitest). It is checked that the title and every check of
 * `gateChecks` become exactly their own `it`, and the `it` body runs the check.
 */
const registered: Array<{
  readonly kind: 'describe' | 'it';
  readonly name: string;
  readonly body: () => void;
}> = [];
const recorder = {
  describe: (name: string, body: () => void): void => {
    registered.push({ kind: 'describe', name, body });
    body();
  },
  it: (name: string, body: () => void): void => {
    registered.push({ kind: 'it', name, body });
  },
};

const root = mkdtempSync(join(tmpdir(), 'contracts-gate-wiring-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('contractsGate: registration', () => {
  it('one describe with the title and one it per check; the it body runs the check', () => {
    registered.length = 0;
    const task = defineContract({ name: 'task', version: '1.0.0', schema: z.object({ id: z.string() }) });
    contractsGate(
      {
        title: 'my contracts',
        root,
        snapshot: () => createSnapshot({ reads: [task] }),
        committed: 'none.json',
        minContracts: 1,
      },
      recorder,
    );
    expect(registered.map(({ kind, name }) => `${kind} ${name}`)).toEqual([
      'describe my contracts',
      'it the snapshot matches the committed one (none.json)',
      'it the sample did not degenerate: at least 1 contract(s)',
    ]);
    expect(() => registered[1]?.body()).toThrow('no committed snapshot none.json');
    expect(() => registered[2]?.body()).not.toThrow();
  });

  it('minContracts 0 is a rejection before registration', () => {
    registered.length = 0;
    expect(() =>
      contractsGate(
        { root, snapshot: () => createSnapshot({}), committed: 'x.json', minContracts: 0 },
        recorder,
      ),
    ).toThrow('minContracts');
    expect(registered).toEqual([]);
  });
});
