import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CONTRACT_FORMAT } from '../constants/contract-format.constant';
import { parseSnapshot } from '../snapshot/parse-snapshot';
import { readDeployedRecord } from '../sources/read-deployed-record';
import { formatGeneration } from './format-generation';

/**
 * The format tag: the current one without a prefix, and documents before 0.4.0 with a
 * namespace prefix of the same generation. Both are read; everything else is a rejection,
 * so that leniency towards the prefix does not become "any string with the right tail".
 */
describe('document format tag', () => {
  const SNAPSHOT = CONTRACT_FORMAT.SNAPSHOT;

  it.each([
    ['contracts-snapshot/2', 2],
    ['contracts-snapshot/1', 1],
    ['acme-contracts-snapshot/2', 2],
    ['acme-corp-contracts-snapshot/2', 2],
    ['a1-contracts-snapshot/1', 1],
  ])('%s is generation %s', (format, generation) => {
    expect(formatGeneration(format, SNAPSHOT)).toBe(generation);
  });

  it.each([
    ['a foreign base', 'contracts-deployed/1'],
    ['a glued prefix', 'acmecontracts-snapshot/2'],
    ['an empty prefix', '-contracts-snapshot/2'],
    ['a prefix with a capital letter', 'Acme-contracts-snapshot/2'],
    ['a prefix with a double hyphen', 'acme--contracts-snapshot/2'],
    ['a prefix starting with a digit', '1acme-contracts-snapshot/2'],
    ['a tail after the base', 'contracts-snapshot-x/2'],
    ['no generation', 'contracts-snapshot'],
    ['an empty generation', 'contracts-snapshot/'],
    ['a generation with a leading zero', 'contracts-snapshot/02'],
    ['a generation that is not a number', 'contracts-snapshot/2a'],
    ['an empty string', ''],
    ['not a string', 2],
    ['no value', undefined],
  ])('%s (%j) is not a tag of this format', (_name, format) => {
    expect(formatGeneration(format, SNAPSHOT)).toBeUndefined();
  });

  it('a snapshot with the former tag is read, and the parsed document carries the current tag', () => {
    for (const format of [SNAPSHOT, 'acme-contracts-snapshot/2']) {
      expect(parseSnapshot(JSON.stringify({ format, contracts: {} }), 'peer')).toEqual({
        format: SNAPSHOT,
        contracts: {},
      });
    }
  });

  it('the former tag of generation /1 is a rejection saying to rebuild, a foreign generation is a format rejection', () => {
    expect(() =>
      parseSnapshot(JSON.stringify({ format: 'acme-contracts-snapshot/1', contracts: {} }), 'peer'),
    ).toThrow(/format \/1 .*rebuild/);
    expect(() =>
      parseSnapshot(JSON.stringify({ format: 'acme-contracts-snapshot/3', contracts: {} }), 'peer'),
    ).toThrow(`format field "acme-contracts-snapshot/3", expected "${SNAPSHOT}"`);
    expect(() =>
      parseSnapshot(JSON.stringify({ format: CONTRACT_FORMAT.DEPLOYED, contracts: {} }), 'peer'),
    ).toThrow(`expected "${SNAPSHOT}"`);
  });

  it('a deployed revision record with the former tag is read, with a foreign one a rejection', () => {
    const root = mkdtempSync(join(tmpdir(), 'contracts-format-'));
    try {
      const file = join(root, 'rec.json');
      const record = { ref: 'a'.repeat(40), snapshotPath: 's', peer: 'p' };
      for (const format of [CONTRACT_FORMAT.DEPLOYED, 'acme-contracts-deployed/1']) {
        writeFileSync(file, JSON.stringify({ format, ...record }));
        expect(readDeployedRecord(file)).toEqual({ format, ...record });
      }
      for (const format of ['acme-contracts-deployed/2', SNAPSHOT, 'acmecontracts-deployed/1']) {
        writeFileSync(file, JSON.stringify({ format, ...record }));
        expect(() => readDeployedRecord(file)).toThrow(`format field ${JSON.stringify(format)}`);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
