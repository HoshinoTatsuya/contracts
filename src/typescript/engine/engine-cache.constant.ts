import type { TypeScriptEngine } from '../../types/type-script-engine.type';

/**
 * Loaded compilers by the path to their package.json: the TypeScript
 * 5.9/6.x module takes hundreds of milliseconds to load, and every program must not pay
 * that again. TS 7 processes do not go here: they belong to programs.
 */
export const ENGINE_CACHE = new Map<string, TypeScriptEngine>();
