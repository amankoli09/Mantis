import traverseModule, {
  type TraverseOptions,
  type Scope
} from '@babel/traverse';

import type { File, Node } from '@babel/types';
import type { ParamDefinition } from '@mantis/core';

type TraverseFn = (
  parent: Node | Node[],
  options?: TraverseOptions
) => void;

const traverse: TraverseFn =
  typeof traverseModule === 'function'
    ? traverseModule as unknown as TraverseFn
    : (traverseModule as unknown as {
        default: TraverseFn
      }).default;

function staticName(
  node: Node,
  computed: boolean
): string | undefined {
  if (!computed && node.type === 'Identifier') {
    return node.name;
  }

  if (node.type === 'StringLiteral') {
    return node.value;
  }

  return undefined;
}

function parameterLocation(
  name: string | undefined
): ParamDefinition['in'] | undefined {
  switch (name) {
    case 'params': return 'path';
    case 'query': return 'query';
    case 'headers': return 'header';
    case 'body': return 'body';
    default: return undefined;
  }
}

function requestLocation(
  node: Node,
  scope: Scope,
  request: Node
): ParamDefinition['in'] | undefined {
  if (node.type !== 'MemberExpression' ||
      node.object.type !== 'Identifier') {
    return undefined;
  }

  const binding = scope.getBinding(node.object.name);

  if (!binding?.constant ||
      binding.identifier !== request) {
    return undefined;
  }

  return parameterLocation(
    staticName(node.property, node.computed)
  );
}

function resolveLocation(
  node: Node,
  scope: Scope,
  request: Node,
  handler: Node,
  position: number
): ParamDefinition['in'] | undefined {
  const direct = requestLocation(node, scope, request);

  if (direct) return direct;

  if (node.type !== 'Identifier') return undefined;

  const binding = scope.getBinding(node.name);

  if (!binding?.constant ||
      binding.kind !== 'const' ||
      !binding.path.isVariableDeclarator() ||
      binding.path.getFunctionParent()?.node !== handler ||
      (binding.path.node.end ?? Infinity) >= position) {
    return undefined;
  }

  const init = binding.path.node.init;

  return init
    ? requestLocation(init, binding.path.scope, request)
    : undefined;
}

export function collectFastifyParams(
  ast: File,
  filePath: string
): Map<Node, ParamDefinition[]> {
  const result = new Map<Node, ParamDefinition[]>();

  function add(
    handler: Node,
    location: ParamDefinition['in'],
    name: string | undefined,
    source: Node
  ) {
    if (!name ||
        ['__proto__', 'prototype', 'constructor'].includes(name)) {
      return;
    }

    const params = result.get(handler) ?? [];

    if (params.length >= 128 ||
        params.some(param =>
          param.in === location && param.name === name
        )) {
      return;
    }

    params.push({
      name,
      in: location,
      required: 'unknown',
      type: 'unknown',
      provenance: {
        kind: 'inferred',
        filePath,
        line: source.loc?.start.line ?? 1,
        column: source.loc?.start.column ?? 0,
      },
    });

    result.set(handler, params);
  }

  traverse(ast, {
    VariableDeclarator(p) {
      const node = p.node;
      const handler = p.getFunctionParent();
      const request = handler?.node.params[0];

      if (!handler ||
          request?.type !== 'Identifier' ||
          node.id.type !== 'ObjectPattern' ||
          !node.init) {
        return;
      }

      const location = resolveLocation(
        node.init,
        p.scope,
        request,
        handler.node,
        node.start ?? -1
      );

      if (!location) return;

      for (const property of node.id.properties) {
        if (property.type !== 'ObjectProperty') continue;

        add(
          handler.node,
          location,
          staticName(property.key, property.computed),
          property
        );
      }
    },

    MemberExpression(p) {
      const outer = p.node;
      const handler = p.getFunctionParent();
      const request = handler?.node.params[0];

      if (!handler || request?.type !== 'Identifier') return;

      const location = resolveLocation(
        outer.object,
        p.scope,
        request,
        handler.node,
        outer.start ?? -1
      );

      if (!location) return;

      const parent = p.parentPath;

      if (parent?.isAssignmentExpression() &&
          parent.node.left === outer &&
          parent.node.operator === '=') {
        return;
      }

      if (parent?.isUnaryExpression({ operator: 'delete' })) {
        return;
      }

      add(
        handler.node,
        location,
        staticName(outer.property, outer.computed),
        outer
      );
    },
  });

  return result;
}

export function mergeFastifyParams(
  pathParams: ParamDefinition[],
  inferredParams: ParamDefinition[],
  declaredParams: ParamDefinition[] = []
): ParamDefinition[] {
  const result = new Map<string, ParamDefinition>();

  for (const param of pathParams) {
    result.set(`${param.in}:${param.name}`, param);
  }

  for (const param of inferredParams) {
    if (param.in === 'path') continue;
    result.set(`${param.in}:${param.name}`, param);
  }

  for (const param of declaredParams) {
    const key = `${param.in}:${param.name}`;

    if (param.in === 'path' && !result.has(key)) {
      continue;
    }

    result.set(key, {
      ...result.get(key),
      ...param,
      required: param.in === 'path' ? true : param.required,
    });
  }

  return [...result.values()];
}
