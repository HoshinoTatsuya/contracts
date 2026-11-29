import { describeThrown } from './describe-thrown';

const messageGetterThrows = (): Error =>
  Object.defineProperty(new Error('original'), 'message', {
    get: () => {
      throw new Error('message getter');
    },
  });

/**
 * The text of a thrown value for a rejection does not throw itself: `String()` on a value
 * without a prototype, with a throwing `toString` / `Symbol.toPrimitive`, and reading
 * a throwing `message` getter throw a TypeError, and in the branch that handles the
 * rejection the original reason would be replaced by it.
 */
describe('describeThrown', () => {
  it.each([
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
    ['an error with a throwing message getter', messageGetterThrows, '[object Error]'],
    [
      'without a prototype but with a string message',
      (): unknown => Object.assign(Object.create(null) as object, { message: 'own message' }),
      'own message',
    ],
    [
      'a revoked Proxy (throws even on the object tag)',
      (): unknown => {
        const proxy = Proxy.revocable({}, {});
        proxy.revoke();
        return proxy.proxy;
      },
      '[value without text]',
    ],
  ])('%s gives a text, not a TypeError', (_label, make, expected) => {
    expect(describeThrown(make())).toBe(expected);
    expect(describeThrown(make(), 'message')).toBe(expected);
  });

  it('an ordinary error gives "Name: message"; in the message form only the message', () => {
    expect(describeThrown(new TypeError('broken'))).toBe('TypeError: broken');
    expect(describeThrown(new TypeError('broken'), 'message')).toBe('broken');
  });

  it('a string, undefined, null, a number, a symbol behave like String()', () => {
    expect(
      ['a string', undefined, null, 42, 10n, Symbol('label')].map((value) => describeThrown(value)),
    ).toEqual(['a string', 'undefined', 'null', '42', '10', 'Symbol(label)']);
  });
});
