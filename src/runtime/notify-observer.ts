import { describeThrown } from './describe-thrown';

/**
 * Calling an observer hook that does not break reading: a metric exception goes out
 * as a process warning: it is visible, but the business read does not suffer from an
 * observation failure.
 */
export function notifyObserver<E>(hook: ((event: E) => void) | undefined, event: E): void {
  if (hook === undefined) {
    return;
  }
  try {
    hook(event);
  } catch (error) {
    process.emitWarning(
      `the contract observer hook failed: ${describeThrown(error, 'message')}`,
      'ContractObserverWarning',
    );
  }
}
