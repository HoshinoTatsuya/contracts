import { z } from 'zod';

import { ContractDefinitionError } from '../errors/contract-definition.error';
import { ContractPayloadError } from '../errors/contract-payload.error';
import { ContractVersionError } from '../errors/contract-version.error';
import { defineContract } from './define-contract';

const schema = z.object({
  taskId: z.string(),
  hosts: z.array(z.object({ name: z.string(), port: z.number().optional() })),
});

const make = (overrides: Partial<Parameters<typeof defineContract>[0]> = {}) =>
  defineContract({ name: 'scan-task', version: '1.2.0', schema, ...overrides } as Parameters<
    typeof defineContract
  >[0]);

const errorOf = (action: () => unknown): unknown => {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('a rejection was expected');
};

describe('contract at runtime: writing', () => {
  it('puts the version into the version field', () => {
    expect(make().write({ taskId: 't', hosts: [] })).toEqual({
      taskId: 't',
      hosts: [],
      contractVersion: '1.2.0',
    });
    expect(make({ versionField: 'v' }).write({ taskId: 't', hosts: [] })).toEqual({
      taskId: 't',
      hosts: [],
      v: '1.2.0',
    });
  });

  it('the writer may not put a field outside the contract (except unknownFields: keep)', () => {
    const error = errorOf(() => make().write({ taskId: 't', hosts: [{ name: 'a', extra: 1 }] } as never));
    expect(error).toBeInstanceOf(ContractPayloadError);
    expect((error as ContractPayloadError).issues.map((issue) => issue.path)).toEqual(['hosts[0].extra']);
    expect(make({ unknownFields: 'keep' }).write({ taskId: 't', hosts: [], extra: 1 } as never)).toEqual({
      taskId: 't',
      hosts: [],
      extra: 1,
      contractVersion: '1.2.0',
    });
  });

  it('an invalid writer payload is a rejection with a path', () => {
    const error = errorOf(() => make().write({ taskId: 1, hosts: [] } as never)) as ContractPayloadError;
    expect(error.issues.map((issue) => issue.path)).toEqual(['taskId']);
  });
});

describe('contract at runtime: tolerant reading', () => {
  it('unknown fields are dropped, the observer reports them with paths', () => {
    const seen: unknown[] = [];
    const contract = make({ observer: { unknownFields: (event) => seen.push(event) } });
    const result = contract.read({
      contractVersion: '1.2.0',
      taskId: 't',
      trace: 'x',
      hosts: [{ name: 'a', weight: 2 }],
    });
    expect(result).toEqual({
      data: { taskId: 't', hosts: [{ name: 'a' }] },
      version: '1.2.0',
      unknownFields: ['trace', 'hosts[].weight'],
      omittedUnknownFields: 0,
    });
    expect(seen).toEqual([
      { contract: 'scan-task', version: '1.2.0', paths: ['trace', 'hosts[].weight'], omitted: 0 },
    ]);
  });

  it('unknownFields: keep: unknown fields are kept (forwarding does not lose the new writer fields)', () => {
    const result = make({ unknownFields: 'keep' }).read({
      contractVersion: '1.2.0',
      taskId: 't',
      trace: 'x',
      hosts: [{ name: 'a', weight: 2 }],
    });
    expect(result.data).toEqual({ taskId: 't', trace: 'x', hosts: [{ name: 'a', weight: 2 }] });
  });

  it('without unknown fields the observer stays silent', () => {
    const unknownFields = jest.fn();
    make({ observer: { unknownFields } }).read({ contractVersion: '1.2.0', taskId: 't', hosts: [] });
    expect(unknownFields).not.toHaveBeenCalled();
  });

  it('a missing required field is a rejection with a path', () => {
    const error = errorOf(() =>
      make().read({ contractVersion: '1.2.0', hosts: [{}] }),
    ) as ContractPayloadError;
    expect(error).toBeInstanceOf(ContractPayloadError);
    expect(error.issues.map((issue) => issue.path).sort()).toEqual(['hosts.0.name', 'taskId']);
    expect(error.message).toContain('taskId');
  });

  it('not an object is a rejection', () => {
    expect(() => make().read('a string')).toThrow(ContractPayloadError);
    expect(() => make().read(null)).toThrow('expected an object, got null');
  });
});

describe('contract at runtime: version', () => {
  const payload = { taskId: 't', hosts: [] };

  it('a foreign major is a rejection, not tolerant reading', () => {
    const error = errorOf(() =>
      make().read({ ...payload, contractVersion: '2.0.0' }),
    ) as ContractVersionError;
    expect([error.name, error.reason, error.received]).toEqual([
      'ContractVersionError',
      'foreign-major',
      '2.0.0',
    ]);
    expect(
      errorOf(() => make({ version: '2.0.0' }).read({ ...payload, contractVersion: '1.9.0' })),
    ).toBeInstanceOf(ContractVersionError);
  });

  it('no version is a rejection; legacyVersion is accepted as the previous version, with a message to the observer', () => {
    expect((errorOf(() => make().read(payload)) as ContractVersionError).reason).toBe('missing');
    const legacyPayload = jest.fn();
    const result = make({ legacyVersion: '1.0.0', observer: { legacyPayload } }).read(payload);
    expect(result.version).toBe('1.0.0');
    expect(legacyPayload).toHaveBeenCalledWith({ contract: 'scan-task', assumedVersion: '1.0.0' });
  });

  it('version not parsed is a rejection', () => {
    for (const received of ['1', 'v1.2.0', '1.2.0-rc', 12, '01.2']) {
      expect([
        received,
        (errorOf(() => make().read({ ...payload, contractVersion: received })) as ContractVersionError)
          .reason,
      ]).toEqual([received, 'malformed']);
    }
  });

  it('a writer newer by minor is read, the observer learns about it; older silently', () => {
    const newerVersion = jest.fn();
    const contract = make({ observer: { newerVersion } });
    expect(contract.read({ ...payload, contractVersion: '1.3.0' }).version).toBe('1.3.0');
    expect(contract.read({ ...payload, contractVersion: '1.1.0' }).version).toBe('1.1.0');
    expect(newerVersion.mock.calls).toEqual([
      [{ contract: 'scan-task', version: '1.3.0', readerVersion: '1.2.0' }],
    ]);
  });

  it('a failed observer hook does not break reading: it goes out as a process warning', () => {
    const warn = jest.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    const contract = make({
      observer: {
        unknownFields: () => {
          throw new Error('metric unavailable');
        },
      },
    });
    expect(contract.read({ ...payload, contractVersion: '1.2.0', x: 1 }).data).toEqual(payload);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('metric unavailable'),
      'ContractObserverWarning',
    );
  });

  it('versionField: null: the version does not travel and is not required', () => {
    const contract = make({ versionField: null });
    expect(contract.write(payload)).toEqual(payload);
    expect(contract.read(payload).version).toBe('1.2.0');
  });
});

describe('contract at runtime: declaration', () => {
  it('an unparsed version, an empty name, legacyVersion of a foreign major are a rejection', () => {
    expect(() => make({ version: '1' })).toThrow(ContractDefinitionError);
    expect(() => make({ name: ' ' })).toThrow('the contract name is empty');
    expect(() => make({ legacyVersion: '0.9.0' })).toThrow('legacyVersion');
  });

  it('the schema itself declares the version field or the root is not an object: a rejection', () => {
    expect(() => make({ schema: z.object({ contractVersion: z.string() }) })).toThrow(
      'the schema itself declares the version field',
    );
    expect(() => make({ schema: z.array(z.string()) })).toThrow('the schema root is not an object');
    expect(() => make({ schema: z.array(z.string()), versionField: null })).not.toThrow();
  });

  it('an example that does not pass the schema or JSON is a rejection at declaration', () => {
    expect(() => make({ examples: [{ taskId: 1, hosts: [] }] })).toThrow('examples[0]');
    expect(() => make({ examples: [{ taskId: 't', hosts: [] }] }).examples).not.toThrow();
  });

  it('wire values: a key builder is taken as a template', () => {
    const contract = make({
      wire: { queue: 'scan-tasks', keys: { lock: (id: string) => `scan:lock:${id}` }, ttlMs: 60_000 },
    });
    expect(contract.wireValues).toEqual({
      queue: { type: 'string', value: 'scan-tasks' },
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a key builder substitution in the snapshot is literal text
      'keys.lock': { type: 'template', arity: 1, value: 'scan:lock:${0}' },
      ttlMs: { type: 'number', value: 60_000 },
    });
    expect(() => make({ wire: { bad: () => 1 } })).toThrow('the key builder returned a non-string');
    expect(() => make({ wire: { bad: Number.NaN } })).toThrow('wire:bad');
  });

  it('an asynchronous schema is a rejection on parse, not a promise instead of data', () => {
    const contract = make({
      schema: z.object({ a: z.string().refine(async () => true) }),
      versionField: null,
    });
    expect(() => contract.read({ a: 'x' })).toThrow('an asynchronous schema');
  });
});
