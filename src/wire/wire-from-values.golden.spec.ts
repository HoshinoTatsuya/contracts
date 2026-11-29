// biome-ignore-all lint/suspicious/noTemplateCurlyInString: wire values are written with ${0} substitutions
import { compareWire } from '../compare/compare-wire';
import { wireFromValues } from './wire-from-values';

/**
 * A "golden" table of taking wire values: every kind of value and every
 * rejection with the exact text; a shared sub-object in two places is not a cycle (a twin of the
 * cycle detector); a builder function with a default parameter is a rejection,
 * an arrow without parentheses (including with parentheses in the body) is a template. The expectations
 * were written from the built package and read by eye.
 */
const outcome = (run: () => unknown): unknown => {
  try {
    return run();
  } catch (error) {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  }
};
const cycle: Record<string, unknown> = {};
cycle.self = cycle;
const shared = { x: 1 };
class Box {
  readonly v = 1;
}
const bare = Object.create(null) as Record<string, unknown>;
bare.k = 'v';

const CASES: ReadonlyArray<readonly [string, unknown, unknown]> = [
  ['null', { n: null }, { n: { type: 'null' } }],
  ['cycle', { c: cycle }, 'ContractDefinitionError: contract (wire:c.self): a circular reference'],
  [
    'a shared sub-object is not a cycle',
    { a: shared, b: shared, list: [shared, shared] },
    {
      'a.x': { type: 'number', value: 1 },
      'b.x': { type: 'number', value: 1 },
      'list[0].x': { type: 'number', value: 1 },
      'list[1].x': { type: 'number', value: 1 },
    },
  ],
  [
    'class instance',
    { b: new Box() },
    'ContractDefinitionError: contract (wire:b): a wire value is not a plain object',
  ],
  ['object without a prototype', { o: bare }, { 'o.k': { type: 'string', value: 'v' } }],
  [
    'symbol',
    { s: Symbol('x') },
    'ContractDefinitionError: contract (wire:s): a value without a wire shape: symbol',
  ],
  [
    'undefined',
    { u: undefined },
    'ContractDefinitionError: contract (wire:u): a value without a wire shape: undefined',
  ],
  ['bigint', { b: 1n }, 'ContractDefinitionError: contract (wire:b): a value without a wire shape: bigint'],
  ['NaN', { n: Number.NaN }, 'ContractDefinitionError: contract (wire:n): a number without a JSON form: NaN'],
  [
    'two values into one path',
    { 'a.b': 1, a: { b: 2 } },
    'ContractDefinitionError: contract (wire:a.b): two values give the same path (a key with a dot or brackets next to a nested object)',
  ],
  [
    'function with a default parameter',
    {
      // biome-ignore lint/complexity/useArrowFunction: the source of the function expression is the subject of the check
      f: function (a = 'x') {
        return a;
      },
    },
    'ContractDefinitionError: contract (wire:f): the key builder has a default parameter or rest: the number of substitutions cannot be determined',
  ],
  [
    'arrow without parentheses, parentheses and a dot in the body',
    { f: (id: string) => `lock(${id}.x)` },
    { f: { type: 'template', arity: 1, value: 'lock(${0}.x)' } },
  ],
];

describe('wireFromValues: exact outcomes', () => {
  it.each(CASES)('%s', (_name, wire, expected) => {
    expect(outcome(() => wireFromValues(wire))).toEqual(expected);
  });

  it('an arrow without parentheses around the parameter is a template (the function source is parsed as is)', () => {
    const noParens = new Function('return id => `lock(${id}.x)`')() as (id: string) => string;
    expect(outcome(() => wireFromValues({ f: noParens }))).toEqual({
      f: { type: 'template', arity: 1, value: 'lock(${0}.x)' },
    });
  });

  it('the contract name is in the rejection; "contract" by default', () => {
    expect(outcome(() => wireFromValues({ n: Number.NaN }, 'scan-task'))).toBe(
      'ContractDefinitionError: scan-task (wire:n): a number without a JSON form: NaN',
    );
  });

  it('values in the difference text: number, boolean, null, a template with arity', () => {
    const verdict = compareWire(
      {
        n: { type: 'number', value: 1 },
        b: { type: 'boolean', value: true },
        z: { type: 'null' },
        t: { type: 'template', arity: 1, value: 'a:${0}' },
        only: { type: 'boolean', value: false },
      },
      {
        n: { type: 'number', value: 2 },
        b: { type: 'boolean', value: false },
        z: { type: 'string', value: 'null' },
        t: { type: 'template', arity: 2, value: 'a:${0}:${1}' },
        theirs: { type: 'null' },
      },
      { contract: 'c', mode: 'mirror' },
    );
    expect(verdict.violations.map((finding) => finding.message)).toEqual([
      'wire "b": here true, on the other side false',
      'wire "n": here 1, on the other side 2',
      'wire "only": exists here (false), not on the other side',
      'wire "t": here `a:${0}` (1 arg.), on the other side `a:${0}:${1}` (2 arg.)',
      'wire "theirs": exists on the other side (null), not here',
      'wire "z": here null, on the other side "null"',
    ]);
  });
});
