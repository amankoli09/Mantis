import type { Scope } from '@babel/traverse';
import type { Node, ObjectExpression } from '@babel/types';
import type { Endpoint } from '@mantis/core';

function resolveHook(
  node: Node,
  scope: Scope
): Node | undefined {
  if (node.type === 'ArrowFunctionExpression' ||
      node.type === 'FunctionExpression') {
    return node;
  }

  if (node.type !== 'Identifier') return undefined;

  const binding = scope.getBinding(node.name);

  if (!binding?.constant) return undefined;

  if (binding.path.isFunctionDeclaration()) {
    return binding.path.node;
  }

  if (binding.kind === 'const' &&
      binding.path.isVariableDeclarator() &&
      (binding.path.node.end ?? Infinity) <
      (node.start ?? -1)) {

    const init = binding.path.node.init;

    if (init?.type === 'ArrowFunctionExpression' ||
        init?.type === 'FunctionExpression') {
      return init;
    }
  }

  return undefined;
}

function jwtCall(
  node: Node,
  request: string
): Node | undefined {
  const expression = node.type === 'AwaitExpression'
    ? node.argument
    : node;

  if (expression.type !== 'CallExpression' ||
      expression.arguments.length !== 0 ||
      expression.callee.type !== 'MemberExpression' ||
      expression.callee.computed ||
      expression.callee.object.type !== 'Identifier' ||
      expression.callee.object.name !== request ||
      expression.callee.property.type !== 'Identifier' ||
      expression.callee.property.name !== 'jwtVerify') {
    return undefined;
  }

  return expression;
}

function inspectHook(node: Node): Node | undefined {
  if (node.type !== 'ArrowFunctionExpression' &&
      node.type !== 'FunctionExpression' &&
      node.type !== 'FunctionDeclaration') {
    return undefined;
  }

  if (!node.async ||
      node.params.length < 1 ||
      node.params.length > 2 ||
      node.params.some(param => param.type !== 'Identifier')) {
    return undefined;
  }

  const request = node.params[0];

  if (request?.type !== 'Identifier') return undefined;

  if (node.body.type !== 'BlockStatement') {
    return jwtCall(node.body, request.name);
  }

  if (node.body.body.length !== 1) return undefined;

  let statement = node.body.body[0];

  if (statement?.type === 'TryStatement') {
    const catchBody = statement.handler?.body.body;

    if (statement.finalizer ||
        statement.block.body.length !== 1 ||
        catchBody?.length !== 1 ||
        catchBody[0]?.type !== 'ThrowStatement') {
      return undefined;
    }

    statement = statement.block.body[0];
  }

  if (statement?.type === 'ExpressionStatement' &&
      statement.expression.type === 'AwaitExpression') {
    return jwtCall(statement.expression, request.name);
  }

  if (statement?.type === 'ReturnStatement' &&
      statement.argument) {
    return jwtCall(statement.argument, request.name);
  }

  return undefined;
}

export function inferFastifyAuth(
  options: ObjectExpression | undefined,
  scope: Scope,
  filePath: string
): Endpoint['auth'] {
  const unknown: Endpoint['auth'] = { type: 'unknown' };

  if (!options || options.properties.length > 128) {
    return unknown;
  }

  const properties = new Map<string, Node>();

  for (const property of options.properties) {
    if (property.type !== 'ObjectProperty' ||
        property.computed) {
      return unknown;
    }

    const key = property.key.type === 'Identifier'
      ? property.key.name
      : property.key.type === 'StringLiteral'
        ? property.key.value
        : undefined;

    if (!key || properties.has(key)) return unknown;

    properties.set(key, property.value);
  }

  for (const phase of [
    'onRequest', 'preValidation', 'preHandler'
  ]) {
    const hook = properties.get(phase);

    if (!hook) continue;

    const entries = hook.type === 'ArrayExpression'
      ? hook.elements
      : [hook];

    if (entries.length > 64 ||
        entries.some(entry =>
          !entry || entry.type === 'SpreadElement'
        )) {
      continue;
    }

    for (const entry of entries) {
      if (!entry) continue;

      const resolved = resolveHook(entry, scope);

      if (!resolved) continue;

      const evidence = inspectHook(resolved);

      if (!evidence) continue;

      return {
        type: 'unknown',
        details: 'JWT verification call found; plugin identity and authentication enforcement are unverified.',
        evidence: {
          filePath,
          line: evidence.loc?.start.line ?? 1,
          signal: 'fastify:jwtVerify-unverified',
        },
      };
    }
  }

  return unknown;
}
