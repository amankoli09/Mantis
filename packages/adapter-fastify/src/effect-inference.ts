import type { File, Node, CallExpression } from '@babel/types';

function isLiteralResponse(node: Node, depth = 0): boolean {
  if (depth > 16) return false;

  switch (node.type) {
    case 'StringLiteral':
    case 'NumericLiteral':
    case 'BooleanLiteral':
    case 'NullLiteral':
      return true;

    case 'ArrayExpression':
      return node.elements.length <= 64 &&
        node.elements.every(element =>
          element !== null &&
          isLiteralResponse(element, depth + 1)
        );

    case 'ObjectExpression':
      return node.properties.length <= 64 &&
        node.properties.every(property => {
          if (property.type !== 'ObjectProperty' ||
              property.computed || property.shorthand) {
            return false;
          }

          const key = property.key.type === 'Identifier'
            ? property.key.name
            : property.key.type === 'StringLiteral'
              ? property.key.value
              : undefined;

          return key !== undefined &&
            !['__proto__', 'constructor', 'prototype', 'then', 'toJSON'].includes(key) &&
            isLiteralResponse(property.value, depth + 1);
        });

    default:
      return false;
  }
}

function isPureHandler(node: Node): boolean {
  if (node.type !== 'ArrowFunctionExpression' &&
      node.type !== 'FunctionExpression' &&
      node.type !== 'FunctionDeclaration') {
    return false;
  }

  if (node.params.length !== 0 ||
      ('generator' in node && node.generator)) {
    return false;
  }

  if (node.body.type === 'BlockStatement') {
    const statements = node.body.body;

    return statements.length === 1 &&
      statements[0]?.type === 'ReturnStatement' &&
      statements[0].argument !== null &&
      statements[0].argument !== undefined &&
      isLiteralResponse(statements[0].argument);
  }

  return isLiteralResponse(node.body);
}

function isStaticListener(call: CallExpression): boolean {
  if (call.arguments.length !== 1 ||
      call.arguments[0]?.type !== 'ObjectExpression') {
    return false;
  }

  const properties = call.arguments[0].properties;

  if (properties.length !== 2) return false;

  const seen = new Set<string>();

  for (const property of properties) {
    if (property.type !== 'ObjectProperty' ||
        property.computed ||
        property.key.type !== 'Identifier' ||
        seen.has(property.key.name)) {
      return false;
    }

    const key = property.key.name;
    const value = property.value;

    if (key === 'host') {
      if (value.type !== 'StringLiteral' ||
          !['127.0.0.1', 'localhost', '::1'].includes(value.value)) {
        return false;
      }
    } else if (key === 'port') {
      if (value.type !== 'NumericLiteral' ||
          !Number.isInteger(value.value) ||
          value.value < 1 ||
          value.value > 65535) {
        return false;
      }
    } else {
      return false;
    }

    seen.add(key);
  }

  return seen.has('host') && seen.has('port');
}

export function hasStaticReadEvidence(
  ast: File,
  target: CallExpression
): boolean {
  const statements = ast.program.body;

  if (statements.length < 3 || statements.length > 64) {
    return false;
  }

  const [importNode, declaration, ...routes] = statements;

  if (importNode?.type !== 'ImportDeclaration' ||
      importNode.source.value !== 'fastify' ||
      importNode.importKind === 'type' ||
      importNode.specifiers.length !== 1 ||
      importNode.specifiers[0]?.type !== 'ImportDefaultSpecifier') {
    return false;
  }

  const factory = importNode.specifiers[0].local.name;

  if (declaration?.type !== 'VariableDeclaration' ||
      declaration.kind !== 'const' ||
      declaration.declarations.length !== 1) {
    return false;
  }

  const instance = declaration.declarations[0]!;

  if (instance.id.type !== 'Identifier' ||
      instance.init?.type !== 'CallExpression' ||
      instance.init.callee.type !== 'Identifier' ||
      instance.init.callee.name !== factory ||
      instance.init.arguments.length !== 0) {
    return false;
  }

  const receiver = instance.id.name;
  const paths = new Set<string>();
  const handlers = new Map<string, Node>();
  let found = false;

  for (const [index, statement] of routes.entries()) {
    if (statement.type === 'FunctionDeclaration') {
      const name = statement.id?.name;

      if (!name ||
          name === receiver ||
          name === factory ||
          handlers.has(name) ||
          !isPureHandler(statement)) {
        return false;
      }

      handlers.set(name, statement);
      continue;
    }

    if (statement.type !== 'ExpressionStatement' ||
        statement.expression.type !== 'CallExpression') {
      return false;
    }

    const call = statement.expression;

    if (call.callee.type !== 'MemberExpression' ||
        call.callee.computed ||
        call.callee.object.type !== 'Identifier' ||
        call.callee.object.name !== receiver ||
        call.callee.property.type !== 'Identifier') {
      return false;
    }

    const method = call.callee.property.name;

    if (method === 'listen') {
      if (index !== routes.length - 1 ||
          !isStaticListener(call)) {
        return false;
      }

      continue;
    }

    if (!['get', 'post', 'put', 'patch', 'delete', 'options']
        .includes(method) ||
        call.arguments.length !== 2) {
      return false;
    }

    const [route, handler] = call.arguments;

    if (route?.type !== 'StringLiteral' ||
        !handler) {
      return false;
    }

    const segments = route.value.split('/');

    if (!route.value.startsWith('/') ||
        (route.value !== '/' &&
          segments.slice(1).some(
            segment => !/^[A-Za-z0-9_-]+$/.test(segment)
          ))) {
      return false;
    }

    const key = `${method}:${route.value}`;

    if (paths.has(key)) return false;

    paths.add(key);

    const resolved = handler.type === 'Identifier'
      ? handlers.get(handler.name)
      : handler;

    if (!resolved ||
        !['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration']
          .includes(resolved.type)) {
      return false;
    }

    if (call === target) {
      found = method === 'get' && isPureHandler(resolved);
    }
  }

  return found;
}
