import { resolve } from 'node:path';

import type ts from 'typescript';

import { CONTRACT_FORMAT } from '../constants/contract-format.constant';
import { ContractDefinitionError } from '../errors/contract-definition.error';
import { canonicalShape } from '../shape/canonical-shape';
import { patternLiteral } from '../shape/pattern-literal';
import { setOwn } from '../shape/set-own';
import { withoutUndefined } from '../shape/without-undefined';
import type { EngineType } from '../types/engine-type.type';
import type { FieldShape } from '../types/field-shape.type';
import type { Shape } from '../types/shape.type';
import type { TypeScriptProgram } from '../types/type-script-program.type';
import { findDeclaration } from './find-declaration';
import { withProgram } from './with-program';

/**
 * The wire shape from a TypeScript interface or type alias, through the
 * COMPILER, not by text: aliases, `extends`, intersections, imports,
 * `Pick`/`Omit`, enums and `as const` dictionaries are expanded into what actually
 * travels, so `'http' | 'https'` and `Proto` (an alias of the same) are one shape,
 * and a line break gives no divergence.
 *
 * String literals and string enums are a set of wire strings (`enum`),
 * optionality is `?`, `| undefined`, and also `unknown`/`any` (an `undefined`
 * value disappears over JSON together with the field), an index signature is
 * an open object (`keep`), without properties it is a record. An interface does not reject
 * unknown fields: `unknownKeys` is `strip` (that a writer on the type may
 * put them, the snapshot marks with `extraFields: 'unchecked'`). `object` is an object or
 * an array with anything; `{}` and `Object` (a primitive fits too) are `opaque`.
 *
 * A function, a symbol, a type parameter, an accessor (`get`/`set`: `JSON.stringify`
 * does not carry a class getter), a recursive type and nesting deeper than
 * `CONTRACT_FORMAT.MAX_SHAPE_DEPTH` (an endlessly expanding generic) are
 * a rejection with a path.
 *
 * The compiler is the installed `typescript` 5.9/6.x or 7.x (the shape is the same,
 * parsing goes through an adapter); without `program` its own program is built and
 * released within the call.
 */
export function shapeFromTypeScript(input: {
  readonly file: string;
  readonly type: string;
  readonly tsconfig?: string;
  /** A compiler package instead of `typescript` (see `createProgram`). */
  readonly compiler?: string;
  readonly program?: TypeScriptProgram;
}): Shape {
  return withProgram(input, (engine, program) => {
    const { syntax } = engine;
    const { checker } = program;
    const source = program.sourceFile(resolve(input.file));
    if (source === undefined) {
      throw new ContractDefinitionError(input.type, input.file, 'file not found by the TypeScript program');
    }
    const declaration = findDeclaration(source, resolve(input.file), input.type, 'type', syntax, checker);
    const anchor: ts.Node = declaration.name ?? declaration;
    const stack: EngineType[] = [];
    let depth = 0;
    const fail = (path: string, detail: string): never => {
      throw new ContractDefinitionError(input.type, path, detail);
    };
    const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const template = (texts: readonly string[], parts: readonly EngineType[], path: string): Shape => {
      let pattern = `^${escapeRegex(texts[0] ?? '')}`;
      parts.forEach((part, index) => {
        const kind = checker.view(part).kind;
        if (kind === 'string') {
          pattern += '[\\s\\S]{0,}';
        } else if (kind === 'number') {
          // As TypeScript checks: a non-empty string whose `+s` is finite (` 1`, `1e5`, `.5`, `0x1F`, spaces).
          pattern +=
            '(?:\\s*(?:[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?|0[xX][0-9a-fA-F]+|0[oO][0-7]+|0[bB][01]+)\\s*|\\s+)';
        } else {
          fail(path, `part of the template type ${checker.typeToString(part)} is not parsed`);
        }
        pattern += escapeRegex(texts[index + 1] ?? '');
      });
      return { kind: 'template', pattern: `${pattern}$` };
    };

    const objectShape = (type: EngineType, path: string): Shape => {
      const typeSymbol = checker.typeSymbol(type);
      const symbolName = typeSymbol === undefined ? undefined : checker.symbolName(typeSymbol);
      if (symbolName === 'Date') {
        return { kind: 'date' };
      }
      // The global `Object` (a primitive fits too): its properties are prototype methods, not wire fields.
      if (
        symbolName === 'Object' &&
        typeSymbol !== undefined &&
        checker.declarations(typeSymbol).some((node) => checker.isDefaultLibrary(node))
      ) {
        return {
          kind: 'opaque',
          reason: 'Object: any value except null and undefined',
          upper: { kind: 'unknown' },
        };
      }
      if (checker.isArray(type)) {
        const [element] = checker.typeArguments(type);
        return {
          kind: 'array',
          element: element === undefined ? { kind: 'unknown' } : visit(element, `${path}[]`),
        };
      }
      if (checker.isTuple(type)) {
        const kinds = checker.tupleElements(type);
        const items: Shape[] = [];
        let rest: Shape | undefined;
        let afterRest = false;
        const every: Shape[] = [];
        let required = 0;
        checker.typeArguments(type).forEach((element, index) => {
          const kind = kinds[index] ?? 'required';
          const shape = visit(element, `${path}[${index}]`);
          every.push(shape);
          if (kind === 'variable') {
            rest = shape;
          } else if (rest !== undefined) {
            // A member AFTER the rest (`[string, ...number[], boolean]`): the shape cannot express such a tuple.
            afterRest = true;
            required += kind === 'optional' ? 0 : 1;
          } else if (kind === 'optional') {
            items.push({ kind: 'union', options: [shape, { kind: 'undefined' }] });
          } else {
            items.push(shape);
            required += 1;
          }
        });
        if (afterRest) {
          return {
            kind: 'opaque',
            reason: 'a tuple with members after the rest: member positions are not fixed',
            upper: {
              kind: 'array',
              element: { kind: 'union', options: every },
              ...(required === 0 ? {} : { minItems: required }),
            },
          };
        }
        return { kind: 'tuple', items, ...(rest === undefined ? {} : { rest }) };
      }
      const properties = checker.properties(type);
      if (checker.isCallable(type)) {
        return fail(path, 'a function in a contract: it does not exist on the wire');
      }
      const indexes = checker.indexInfos(type);
      if (properties.length === 0 && indexes.length === 0 && symbolName === '__type') {
        return {
          kind: 'opaque',
          reason: '{}: any value except null and undefined',
          upper: { kind: 'unknown' },
        };
      }
      const fields: Record<string, FieldShape> = {};
      for (const property of properties) {
        // A symbol key (`[Symbol.iterator]`, `__@iterator@37`) and a private class field are not carried by JSON.
        const escaped = checker.escapedName(property);
        if (escaped.startsWith('__@') || escaped.startsWith('__#')) {
          continue;
        }
        const name = checker.symbolName(property);
        const fieldPath = path === '' ? name : `${path}.${name}`;
        if (checker.symbolIs(property, 'method')) {
          fail(fieldPath, 'a method in a contract: it does not exist on the wire');
        }
        if (checker.symbolIs(property, 'accessor')) {
          fail(
            fieldPath,
            'an accessor (get/set): whether it travels over JSON is up to the implementation; JSON.stringify does not carry a class getter',
          );
        }
        const propertyType = checker.typeOfSymbolAt(property, anchor);
        const propertyKind = checker.view(propertyType).kind;
        const loose = propertyKind === 'any' || propertyKind === 'unknown';
        const inner = withoutUndefined(visit(propertyType, fieldPath));
        setOwn(fields, name, {
          optional: checker.symbolIs(property, 'optional') || inner.hadUndefined || loose,
          shape: inner.shape,
        });
      }
      if (indexes.length > 1) {
        return fail(path, 'several index signatures');
      }
      const [index] = indexes;
      if (index === undefined) {
        return { kind: 'object', fields, unknownKeys: 'strip' };
      }
      // JSON drops a property with the value undefined: on the wire record values are without undefined.
      const value = withoutUndefined(visit(index.value, `${path}{*}`)).shape;
      if (properties.length === 0) {
        const keyIsNumber = checker.view(index.key).kind === 'number';
        return {
          kind: 'record',
          key: keyIsNumber
            ? // The key is String(number): `1`, `-1.5`, `1e+21`, `NaN`, `Infinity`.
              {
                kind: 'string',
                patterns: [patternLiteral('^(?:-?\\d+(?:\\.\\d+)?(?:e[+-]\\d+)?|NaN|-?Infinity)$', '')],
              }
            : visit(index.key, `${path}{key}`),
          value,
        };
      }
      return { kind: 'object', fields, unknownKeys: 'keep', rest: value };
    };

    const visitAt = (type: EngineType, path: string): Shape => {
      const view = checker.view(type);
      switch (view.kind) {
        // A module or name not found is substituted by the compiler as any ("error"): that is not "anything" but an unknown shape.
        case 'error':
          return fail(
            path,
            `the type is not resolved by the compiler (module or name not found): the shape is unknown`,
          );
        case 'any':
        case 'unknown':
          return { kind: 'unknown' };
        case 'never':
          return { kind: 'never' };
        case 'undefined':
          return { kind: 'undefined' };
        case 'null':
          return { kind: 'null' };
        case 'string-literal':
          return { kind: 'enum', values: [view.value] };
        case 'number-literal':
        case 'boolean-literal':
          return { kind: 'literal', value: view.value };
        case 'bigint':
          return { kind: 'bigint' };
        case 'boolean':
          return { kind: 'boolean' };
        case 'string':
          return { kind: 'string' };
        case 'number':
          return { kind: 'number' };
        case 'template':
          return template(view.texts, view.parts, path);
        case 'non-primitive':
          // `object`: an object or an array, anything inside.
          return {
            kind: 'union',
            options: [
              { kind: 'object', fields: {}, unknownKeys: 'keep', rest: { kind: 'unknown' } },
              { kind: 'array', element: { kind: 'unknown' } },
            ],
          };
        case 'unshaped':
          return fail(path, `type ${checker.typeToString(type)} has no wire shape`);
        case 'union':
          return { kind: 'union', options: view.members.map((member) => visit(member, path)) };
        default:
          break;
      }
      if (stack.includes(type)) {
        return fail(
          path,
          `recursive type ${checker.typeToString(type)}: a snapshot of recursion is not supported`,
        );
      }
      stack.push(type);
      try {
        if (view.kind === 'intersection') {
          const primitive = view.members.find((member) => checker.isPrimitiveLike(member));
          // A branded primitive (`string & { __brand: 'Id' }`) is the primitive itself on the wire.
          return primitive === undefined ? objectShape(type, path) : visit(primitive, path);
        }
        if (view.kind === 'object') {
          return objectShape(type, path);
        }
        return fail(path, `type ${checker.typeToString(type)} is not parsed`);
      } finally {
        stack.pop();
      }
    };

    const visit = (type: EngineType, path: string): Shape => {
      if (depth >= CONTRACT_FORMAT.MAX_SHAPE_DEPTH) {
        return fail(
          path,
          `type deeper than ${CONTRACT_FORMAT.MAX_SHAPE_DEPTH} levels (an endlessly expanding generic?)`,
        );
      }
      depth += 1;
      try {
        return visitAt(type, path);
      } finally {
        depth -= 1;
      }
    };

    return canonicalShape(visit(checker.typeAt(anchor), ''));
  });
}
