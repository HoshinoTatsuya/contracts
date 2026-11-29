/**
 * The `process` of the main Node realm. Under jest the package code runs in a
 * vm context with a COPY of `process`, and jest 30.5+ replaces the copy's
 * `getBuiltinModule` with its own module registry, which does not load ESM without
 * `--experimental-vm-modules` (`Must use import to load ES
 * Module`), and the synchronous TypeScript 7 API is ESM. The function constructor of the
 * main realm is taken from a built-in Node function that the jest environment
 * passes as is (`Buffer`); outside jest it is the same realm and the same `process`.
 * If no real `process` with `getBuiltinModule` is found, the `process` of the current
 * context.
 */
export function hostProcess(): NodeJS.Process {
  const HostFunction = Buffer.constructor as FunctionConstructor;
  const host = new HostFunction('return typeof process === "object" ? process : undefined')() as
    | NodeJS.Process
    | undefined;
  return typeof host?.getBuiltinModule === 'function' ? host : process;
}
