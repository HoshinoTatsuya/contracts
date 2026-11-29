import { resolve } from 'node:path';

import type ts from 'typescript';

import { ContractDefinitionError } from '../errors/contract-definition.error';
import { setOwn } from '../shape/set-own';
import type { TypeScriptProgram } from '../types/type-script-program.type';
import type { WireValue } from '../types/wire-value.type';
import { findDeclaration } from './find-declaration';
import { withProgram } from './with-program';

/**
 * Wire values from a TypeScript source, by parsing and evaluation, not by
 * substring search: a comment and the number spelling (`20 * 60_000` against
 * `1_200_000`) do not affect the result. For a side that does not declare the
 * contract through `defineContract` yet but keeps a dictionary of constants.
 *
 * Paths are as in `wireFromValues` with the object `{ NAME }`: `QUEUE_NAMES.scan`,
 * `KEYS.lock`. Recognized: strings, numbers (with `+ - * / % **` and unary minus),
 * `true`/`false`/`null`, template strings from constants, references to constants and
 * enum members (including imported ones, through the compiler), nested
 * objects and arrays, `Object.freeze(…)`, `as const`/`satisfies`, and
 * key builders: arrow functions whose body is a template of parameters and
 * constants (`(id) => \`lock:${id}\`` → `lock:${0}`). Everything else is a rejection:
 * "could not parse" and "matches" are different answers.
 *
 * The compiler is the installed `typescript` 5.9/6.x or 7.x; without `program`
 * its own program is built and released within the call.
 */
export function wireFromTypeScript(input: {
  readonly file: string;
  readonly names: readonly string[];
  readonly tsconfig?: string;
  /** A compiler package instead of `typescript` (see `createProgram`). */
  readonly compiler?: string;
  readonly program?: TypeScriptProgram;
}): Record<string, WireValue> {
  return withProgram(input, (engine, program) => {
    const { syntax } = engine;
    const { checker } = program;
    const source = program.sourceFile(resolve(input.file));
    if (source === undefined) {
      throw new ContractDefinitionError('wire', input.file, 'file not found by the TypeScript program');
    }
    const values: Record<string, WireValue> = {};
    const fail = (path: string, node: ts.Node): never => {
      throw new ContractDefinitionError(
        'wire',
        path,
        `the value form is not parsed: ${node.getText(node.getSourceFile()).slice(0, 200)}`,
      );
    };
    // The key "a.b" and a nested a: { b } give the same path: the second value would silently overwrite the first.
    const put = (path: string, entry: WireValue): void => {
      if (Object.hasOwn(values, path)) {
        throw new ContractDefinitionError(
          'wire',
          path,
          'two values give the same path (a key with a dot next to a nested object)',
        );
      }
      setOwn(values, path, entry);
    };
    const unwrap = (node: ts.Expression): ts.Expression => {
      let current = node;
      while (
        syntax.isAsExpression(current) ||
        syntax.isSatisfiesExpression(current) ||
        syntax.isParenthesizedExpression(current) ||
        syntax.isNonNullExpression(current) ||
        syntax.isTypeAssertionExpression(current)
      ) {
        current = current.expression;
      }
      if (
        syntax.isCallExpression(current) &&
        current.arguments.length === 1 &&
        syntax.isPropertyAccessExpression(current.expression) &&
        current.expression.getText() === 'Object.freeze'
      ) {
        return unwrap(current.arguments[0] as ts.Expression);
      }
      return current;
    };

    type Scalar = string | number | boolean | null;

    // let/var may be reassigned before sending: the declared value is not what goes on the wire.
    const isConst = (declaration: ts.VariableDeclaration): boolean =>
      syntax.isVariableDeclarationList(declaration.parent) &&
      (declaration.parent.flags & syntax.NodeFlags.Const) !== 0;
    const notConst = (path: string): never => {
      throw new ContractDefinitionError(
        'wire',
        path,
        'declared with let/var: the value may be reassigned before sending; const is required',
      );
    };

    /** The declaration an identifier or a member access points to. */
    const resolveNode = (node: ts.Expression, path: string): ts.Expression | number | string => {
      let symbol = checker.symbolAt(node);
      const first = symbol === undefined ? undefined : checker.valueDeclaration(symbol);
      if (first !== undefined && syntax.isShorthandPropertyAssignment(first)) {
        symbol = checker.shorthandValueSymbol(first);
      }
      if (symbol !== undefined) {
        symbol = checker.resolveAlias(symbol);
      }
      const declaration =
        symbol === undefined
          ? undefined
          : (checker.valueDeclaration(symbol) ?? checker.declarations(symbol)[0]);
      if (declaration === undefined) {
        return fail(path, node);
      }
      if (syntax.isEnumMember(declaration)) {
        const value = checker.constantValue(declaration);
        return value === undefined ? fail(path, node) : value;
      }
      if (syntax.isVariableDeclaration(declaration) && declaration.initializer !== undefined) {
        return isConst(declaration) ? declaration.initializer : notConst(path);
      }
      if (syntax.isPropertyAssignment(declaration)) {
        return declaration.initializer;
      }
      return fail(path, node);
    };

    const scalar = (node: ts.Expression, path: string, params: readonly string[], depth: number): Scalar => {
      if (depth > 32) {
        return fail(path, node);
      }
      const expression = unwrap(node);
      if (syntax.isStringLiteral(expression) || syntax.isNoSubstitutionTemplateLiteral(expression)) {
        return expression.text;
      }
      if (syntax.isNumericLiteral(expression)) {
        // Digit separators (`60_000`) are already removed by the compiler in text.
        return Number(expression.text);
      }
      if (expression.kind === syntax.SyntaxKind.TrueKeyword) {
        return true;
      }
      if (expression.kind === syntax.SyntaxKind.FalseKeyword) {
        return false;
      }
      if (expression.kind === syntax.SyntaxKind.NullKeyword) {
        return null;
      }
      if (syntax.isPrefixUnaryExpression(expression)) {
        const operand = scalar(expression.operand, path, params, depth + 1);
        if (typeof operand !== 'number') {
          return fail(path, expression);
        }
        if (expression.operator === syntax.SyntaxKind.MinusToken) {
          return -operand;
        }
        return expression.operator === syntax.SyntaxKind.PlusToken ? operand : fail(path, expression);
      }
      if (syntax.isTemplateExpression(expression)) {
        return (
          expression.head.text +
          expression.templateSpans
            .map((span) => `${String(scalar(span.expression, path, params, depth + 1))}${span.literal.text}`)
            .join('')
        );
      }
      if (syntax.isBinaryExpression(expression)) {
        const left = scalar(expression.left, path, params, depth + 1);
        const right = scalar(expression.right, path, params, depth + 1);
        if (expression.operatorToken.kind === syntax.SyntaxKind.PlusToken) {
          if (typeof left === 'string' || typeof right === 'string') {
            return `${String(left)}${String(right)}`;
          }
        }
        if (typeof left !== 'number' || typeof right !== 'number') {
          return fail(path, expression);
        }
        switch (expression.operatorToken.kind) {
          case syntax.SyntaxKind.PlusToken:
            return left + right;
          case syntax.SyntaxKind.MinusToken:
            return left - right;
          case syntax.SyntaxKind.AsteriskToken:
            return left * right;
          case syntax.SyntaxKind.SlashToken:
            return left / right;
          case syntax.SyntaxKind.PercentToken:
            return left % right;
          case syntax.SyntaxKind.AsteriskAsteriskToken:
            return left ** right;
          default:
            return fail(path, expression);
        }
      }
      if (syntax.isIdentifier(expression) && params.includes(expression.text)) {
        return `\${${params.indexOf(expression.text)}}`;
      }
      if (syntax.isIdentifier(expression) || syntax.isPropertyAccessExpression(expression)) {
        const target = resolveNode(expression, path);
        return typeof target === 'object' ? scalar(target, path, params, depth + 1) : target;
      }
      return fail(path, expression);
    };

    /** A key builder is an arrow, a function expression or a function declaration: the body is a template of parameters. */
    const builder = (
      fn: ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration,
      path: string,
      depth: number,
    ): void => {
      const params = fn.parameters.map((parameter) =>
        syntax.isIdentifier(parameter.name) &&
        parameter.dotDotDotToken === undefined &&
        parameter.initializer === undefined
          ? parameter.name.text
          : fail(path, fn),
      );
      let body: ts.Expression | undefined;
      if (fn.body === undefined) {
        body = undefined;
      } else if (syntax.isBlock(fn.body)) {
        const [statement] = fn.body.statements;
        body =
          fn.body.statements.length === 1 && statement !== undefined && syntax.isReturnStatement(statement)
            ? statement.expression
            : undefined;
      } else {
        body = fn.body;
      }
      if (body === undefined) {
        fail(path, fn);
        return;
      }
      const rendered = scalar(body, path, params, depth + 1);
      if (typeof rendered !== 'string') {
        fail(path, fn);
      }
      put(path, { type: 'template', arity: params.length, value: rendered as string });
    };

    const visit = (node: ts.Expression, path: string, depth: number): void => {
      if (depth > 32) {
        fail(path, node);
      }
      const expression = unwrap(node);
      if (syntax.isObjectLiteralExpression(expression)) {
        for (const property of expression.properties) {
          let key: string | undefined;
          let value: ts.Expression | undefined;
          if (syntax.isPropertyAssignment(property)) {
            value = property.initializer;
            if (
              syntax.isIdentifier(property.name) ||
              syntax.isStringLiteral(property.name) ||
              syntax.isNumericLiteral(property.name)
            ) {
              key = property.name.text;
            } else if (syntax.isComputedPropertyName(property.name)) {
              const computed = scalar(property.name.expression, path, [], depth + 1);
              key =
                typeof computed === 'string' || typeof computed === 'number' ? String(computed) : undefined;
            }
          } else if (syntax.isShorthandPropertyAssignment(property)) {
            key = property.name.text;
            value = property.name;
          }
          // A method, a getter, a spread and a key that does not reduce to a string go here too: there is no key.
          if (key === undefined || value === undefined) {
            fail(path, property as unknown as ts.Expression);
          }
          visit(value as ts.Expression, `${path}.${String(key)}`, depth + 1);
        }
        return;
      }
      if (syntax.isArrayLiteralExpression(expression)) {
        expression.elements.forEach((element, index) => {
          if (syntax.isSpreadElement(element)) {
            fail(path, element);
          }
          visit(element, `${path}[${index}]`, depth + 1);
        });
        return;
      }
      if (syntax.isArrowFunction(expression) || syntax.isFunctionExpression(expression)) {
        builder(expression, path, depth);
        return;
      }
      if (syntax.isIdentifier(expression) || syntax.isPropertyAccessExpression(expression)) {
        const target = resolveNode(expression, path);
        if (typeof target === 'object') {
          visit(target, path, depth + 1);
          return;
        }
        put(
          path,
          typeof target === 'string' ? { type: 'string', value: target } : { type: 'number', value: target },
        );
        return;
      }
      const value = scalar(expression, path, [], depth + 1);
      if (typeof value === 'number' && !Number.isFinite(value)) {
        fail(path, expression);
      }
      put(
        path,
        value === null
          ? { type: 'null' }
          : typeof value === 'string'
            ? { type: 'string', value }
            : typeof value === 'number'
              ? { type: 'number', value }
              : { type: 'boolean', value },
      );
    };

    for (const name of input.names) {
      const declaration = findDeclaration(source, resolve(input.file), name, 'value', syntax, checker);
      if (syntax.isEnumDeclaration(declaration)) {
        for (const member of declaration.members) {
          const value = checker.constantValue(member);
          const path = `${name}.${member.name.getText()}`;
          if (value === undefined) {
            fail(path, member.name as unknown as ts.Expression);
          }
          put(
            path,
            typeof value === 'string'
              ? { type: 'string', value }
              : { type: 'number', value: value as number },
          );
        }
      } else if (syntax.isVariableDeclaration(declaration) && declaration.initializer !== undefined) {
        if (!isConst(declaration)) {
          notConst(name);
        }
        visit(declaration.initializer, name, 0);
      } else if (syntax.isFunctionDeclaration(declaration)) {
        builder(declaration, name, 0);
      } else {
        fail(name, declaration);
      }
    }
    return values;
  });
}
