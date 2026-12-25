import type { Node, ObjectExpression } from '@babel/types';
import type { Endpoint } from '@mantis/core';

const hookOrder = [
  'onRequest',
  'preParsing',
  'preValidation',
  'preHandler',
  'preSerialization',
  'onSend',
  'onResponse',
  'onError',
] as const;

function hookName(
  node: Node,
  phase: string
): string | undefined {
  if (node.type === 'Identifier') {
    return node.name;
  }

  if (node.type === 'MemberExpression' &&
      !node.computed &&
      node.object.type === 'Identifier' &&
      node.property.type === 'Identifier') {
    return `${node.object.name}.${node.property.name}`;
  }

  if (node.type === 'ArrowFunctionExpression' ||
      node.type === 'FunctionExpression') {
    return `${phase}:<inline>`;
  }

  return undefined;
}

export function extractFastifyMiddleware(
  options: ObjectExpression | undefined
): Endpoint['middleware'] {
  if (!options || options.properties.length > 128) return [];

  const hooks = new Map<string, Node>();

  for (const property of options.properties) {
    if (property.type !== 'ObjectProperty' ||
        property.computed) {
      return [];
    }

    const key = property.key.type === 'Identifier'
      ? property.key.name
      : property.key.type === 'StringLiteral'
        ? property.key.value
        : undefined;

    if (!key || hooks.has(key)) return [];

    hooks.set(key, property.value);
  }

  const result: Endpoint['middleware'] = [];

  for (const phase of hookOrder) {
    const hook = hooks.get(phase);

    if (!hook) continue;

    const entries = hook.type === 'ArrayExpression'
      ? hook.elements
      : [hook];

    if (entries.length > 64 ||
        entries.some(entry =>
          !entry || !hookName(entry, phase)
        )) {
      continue;
    }

    for (const entry of entries) {
      if (!entry) continue;

      const name = hookName(entry, phase);

      if (!name) continue;

      result.push({ name });
    }
  }

  return result;
}
