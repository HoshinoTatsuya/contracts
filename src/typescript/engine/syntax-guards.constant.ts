import { deepFreeze } from '../../deep-freeze';

/**
 * Node kind checks that shape and value parsing uses to walk the tree. The names are
 * as in TypeScript 5.9/6.x; in TS 7 the same functions are in the `ast/is` entry, except
 * the renamed ones (`NATIVE_GUARD_NAMES`). The list is both the facade dictionary and the API shape
 * check: an unfamiliar compiler without any of them is a rejection naming it.
 */
export const SYNTAX_GUARDS = [
  'isArrayLiteralExpression',
  'isArrowFunction',
  'isAsExpression',
  'isBinaryExpression',
  'isBlock',
  'isCallExpression',
  'isComputedPropertyName',
  'isEnumDeclaration',
  'isEnumMember',
  'isExportDeclaration',
  'isExternalModuleReference',
  'isFunctionDeclaration',
  'isFunctionExpression',
  'isIdentifier',
  'isImportDeclaration',
  'isImportTypeNode',
  'isInterfaceDeclaration',
  'isLiteralTypeNode',
  'isNamedExports',
  'isNoSubstitutionTemplateLiteral',
  'isNonNullExpression',
  'isNumericLiteral',
  'isObjectLiteralExpression',
  'isParenthesizedExpression',
  'isPrefixUnaryExpression',
  'isPropertyAccessExpression',
  'isPropertyAssignment',
  'isReturnStatement',
  'isSatisfiesExpression',
  'isShorthandPropertyAssignment',
  'isSpreadElement',
  'isStringLiteral',
  'isTemplateExpression',
  'isTypeAliasDeclaration',
  'isTypeAssertionExpression',
  'isVariableDeclaration',
  'isVariableDeclarationList',
  'isVariableStatement',
] as const;
deepFreeze(SYNTAX_GUARDS);
