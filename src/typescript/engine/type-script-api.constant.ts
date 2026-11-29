import { deepFreeze } from '../../deep-freeze';

/**
 * What parsing takes from the compiler besides node kind checks: the names of flags and
 * node kinds (the numbers differ between TS 5.9/6.x and TS 7, so they are taken by name from
 * the installed package), JS API 5.9/6.x members and the layouts of the TS 7 programmatic API.
 * The same list is a shape check: a package that lacks something is
 * a rejection naming what is missing, not a `TypeError` in the middle of parsing.
 */
export const TYPE_SCRIPT_API = {
  typeFlags: [
    'Any',
    'Unknown',
    'Never',
    'Undefined',
    'Void',
    'Null',
    'StringLiteral',
    'NumberLiteral',
    'BooleanLiteral',
    'BigInt',
    'BigIntLiteral',
    'Boolean',
    'String',
    'Number',
    'TemplateLiteral',
    'NonPrimitive',
    'TypeParameter',
    'ESSymbolLike',
    'Index',
    'Union',
    'Intersection',
    'Object',
    'StringLike',
    'NumberLike',
    'BooleanLike',
    'BigIntLike',
  ],
  symbolFlags: ['Alias', 'Optional', 'Method', 'Accessor'],
  elementFlags: ['Optional', 'Variable'],
  syntaxKinds: [
    'PlusToken',
    'MinusToken',
    'AsteriskToken',
    'AsteriskAsteriskToken',
    'SlashToken',
    'PercentToken',
    'TrueKeyword',
    'FalseKeyword',
    'NullKeyword',
  ],
  nodeFlags: ['Const'],
  /** JS API TypeScript 5.9/6.x. */
  classic: [
    'createProgram',
    'createSourceFile',
    'readConfigFile',
    'parseJsonConfigFileContent',
    'flattenDiagnosticMessageText',
    'sys',
    'ScriptTarget',
    'ModuleKind',
    'ModuleResolutionKind',
    'TypeFlags',
    'SymbolFlags',
    'ElementFlags',
    'SyntaxKind',
    'NodeFlags',
  ],
  /**
   * Layouts of the synchronous TS 7 API, from newest to oldest. 7.1 moved the entries from
   * `unstable/*` to the package root and replaced `updateSnapshot` with `createSnapshot`
   * with a file system layer; 7.0 opens the project through file system
   * callbacks.
   */
  nativeLayouts: [
    { dialect: 'create-snapshot', prefix: '', open: 'createSnapshot' },
    { dialect: 'update-snapshot', prefix: '/unstable', open: 'updateSnapshot' },
  ],
  nativeFunctions: ['isErrorType'],
  nativeEnums: ['TypeFlags', 'SymbolFlags', 'ElementFlags', 'SignatureKind'],
  nativeChecker: [
    'getSymbolAtLocation',
    'getAliasedSymbol',
    'getExportsOfModule',
    'getShorthandAssignmentValueSymbol',
    'getConstantValue',
    'getTypeAtLocation',
    'getTypeOfSymbolAtLocation',
    'typeToString',
    'isArrayType',
    'isTupleType',
    'getTypeArguments',
    'getPropertiesOfType',
    'getIndexInfosOfType',
    'getSignaturesOfType',
    'getStringType',
  ],
  nativeProgram: ['getSourceFile', 'isSourceFileDefaultLibrary', 'getConfigFileParsingDiagnostics'],
  nativeType: ['getTypes', 'getSymbol', 'getTarget'],
  nativeNodeHandle: ['resolve'],
  /**
   * The fallback compiler when the project's `typescript` does not fit (no package or
   * an unfamiliar API shape): the former JS API as a separate package (TypeScript 6).
   */
  fallback: '@typescript/typescript6',
  /** Node kind checks renamed in TS 7: 5.9/6.x name → name in the `ast/is` entry. */
  nativeGuardNames: { isTypeAssertionExpression: 'isTypeAssertion' },
} as const;
deepFreeze(TYPE_SCRIPT_API);
