import { z } from 'zod';

import { ContractDefinitionError } from '../errors/contract-definition.error';
import { ContractPayloadError } from '../errors/contract-payload.error';
import { defineContract } from './define-contract';

/** Rejections at contract declaration and when reading a non-object, with the exact text. */
describe('contract declaration: rejections', () => {
  const schema = z.object({ id: z.string() });
  it.each([
    [
      'empty name',
      () => defineContract({ name: '  ', version: '1.0.0', schema }),
      'contract: the contract name is empty',
    ],
    [
      'version not parsed',
      () => defineContract({ name: 'c', version: 'v1', schema }),
      'c: version is not parsed: "v1" (expected MAJOR.MINOR[.PATCH])',
    ],
    [
      'legacyVersion is not a version',
      () => defineContract({ name: 'c', version: '1.0.0', schema, legacyVersion: 'x' }),
      'c: legacyVersion "x" is not a version of the same major as 1.0.0',
    ],
    [
      'legacyVersion of a foreign major',
      () => defineContract({ name: 'c', version: '2.0.0', schema, legacyVersion: '1.9.0' }),
      'c: legacyVersion "1.9.0" is not a version of the same major as 2.0.0',
    ],
    [
      'a non-object root with a version field',
      () => defineContract({ name: 'c', version: '1.0.0', schema: z.string() }),
      'c: the version field travels in the payload, but the schema root is not an object',
    ],
    [
      'a union variant is not an object',
      () => defineContract({ name: 'c', version: '1.0.0', schema: z.union([z.object({}), z.string()]) }),
      'c: the version field travels in the payload, but the schema root is not an object',
    ],
    [
      'the schema itself declares the version field',
      () =>
        defineContract({ name: 'c', version: '1.0.0', schema: z.object({ contractVersion: z.string() }) }),
      'c (contractVersion): the schema itself declares the version field',
    ],
    [
      'the version field in a union variant',
      () =>
        defineContract({
          name: 'c',
          version: '1.0.0',
          schema: z.union([z.object({ a: z.string() }), z.object({ v: z.string() })]),
          versionField: 'v',
        }),
      'c (v): the schema itself declares the version field',
    ],
    [
      'the example does not pass the schema',
      () => defineContract({ name: 'c', version: '1.0.0', schema, examples: [{ id: 1 }, 'x'] }),
      'c (examples[0]): the example does not pass the schema: id: ',
    ],
    [
      'a non-object example: path "(root)"',
      () => defineContract({ name: 'c', version: '1.0.0', schema, examples: ['x'] }),
      'c (examples[0]): the example does not pass the schema: (root): ',
    ],
    [
      'the example does not survive JSON',
      () =>
        defineContract({
          name: 'c',
          version: '1.0.0',
          schema: z.object({ id: z.string(), at: z.unknown() }),
          examples: [{ id: 'x', at: new Date(0) }],
        }),
      'c (examples[0]): the example does not survive JSON without losses',
    ],
  ] as const)('%s', (_name, define, message) => {
    expect(define).toThrow(ContractDefinitionError);
    expect(define).toThrow(message);
  });

  it('the version field goes both into an object under refine and into union variants', () => {
    expect(() =>
      defineContract({
        name: 'c',
        version: '1.0.0',
        schema: z.object({ id: z.string() }).refine(() => true),
      }),
    ).not.toThrow();
    expect(() =>
      defineContract({
        name: 'c',
        version: '1.0.0',
        schema: z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]),
      }),
    ).not.toThrow();
    expect(() =>
      defineContract({ name: 'c', version: '1.0.0', schema: z.string(), versionField: null }),
    ).not.toThrow();
  });

  it('reading a non-object with a version field is a rejection with the kind of what arrived', () => {
    const contract = defineContract({ name: 'c', version: '1.0.0', schema });
    expect(() => contract.read(null)).toThrow(
      'c: the payload does not match the contract: (root): expected an object, got null',
    );
    expect(() => contract.read([1])).toThrow(ContractPayloadError);
    expect(() => contract.read('x')).toThrow('expected an object, got string');
  });

  it('newerVersion only for a strictly newer version', () => {
    const seen: string[] = [];
    const contract = defineContract({
      name: 'c',
      version: '1.2.0',
      schema,
      observer: { newerVersion: (event) => seen.push(event.version) },
    });
    contract.read({ contractVersion: '1.2.0', id: 'x' });
    contract.read({ contractVersion: '1.1.0', id: 'x' });
    contract.read({ contractVersion: '1.3.0', id: 'x' });
    expect(seen).toEqual(['1.3.0']);
  });
});
