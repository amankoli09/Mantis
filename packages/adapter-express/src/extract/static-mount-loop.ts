import type { Binding, NodePath } from '@babel/traverse';
import type { CallExpression, Node, ObjectExpression } from '@babel/types';

/** Resolve a single declarative `routes.forEach(r => router.use(r.path, r.route))`.
 * Only literal arrays with a single use and a single callback expression qualify.
 * No application code is executed and all other patterns remain unresolved.
 */
export function resolveStaticMountLoop(path: NodePath<CallExpression>): Array<{ prefix: string; target: string }> | null {
  const args = path.node.arguments;
  if (args.length !== 2 || args[0]?.type !== 'MemberExpression' || args[1]?.type !== 'MemberExpression') return null;
  const [prefix, target] = args;
  if (prefix.computed || target.computed || prefix.object.type !== 'Identifier' || target.object.type !== 'Identifier' ||
      prefix.object.name !== target.object.name || prefix.property.type !== 'Identifier' || target.property.type !== 'Identifier') return null;
  const callback = path.findParent((parent) => parent.isArrowFunctionExpression() || parent.isFunctionExpression());
  if (!callback || !(callback.isArrowFunctionExpression() || callback.isFunctionExpression())) return null;
  const fn = callback.node;
  if (fn.async || fn.generator || fn.params.length !== 1 || fn.params[0]?.type !== 'Identifier' || fn.params[0].name !== prefix.object.name) return null;
  const body = fn.body;
  const expression = body.type === 'BlockStatement'
    ? body.body.length === 1 && body.body[0]?.type === 'ExpressionStatement' ? body.body[0].expression : null
    : body;
  if (expression !== path.node) return null;
  const call = callback.parentPath;
  if (!call?.isCallExpression() || call.node.arguments.length !== 1 || call.node.arguments[0] !== fn) return null;
  const callee = call.node.callee;
  if (callee.type !== 'MemberExpression' || callee.computed || callee.property.type !== 'Identifier' || callee.property.name !== 'forEach') return null;
  let array: Node = callee.object;
  let declarationScope = call.scope;
  if (array.type === 'Identifier') {
    const binding: Binding | undefined = call.scope.getBinding(array.name);
    if (!binding || binding.kind !== 'const' || !binding.constant || binding.referencePaths.length !== 1 ||
        !binding.path.isVariableDeclarator() || !binding.path.node.init) return null;
    array = binding.path.node.init;
    declarationScope = binding.path.scope;
  }
  if (array.type !== 'ArrayExpression' || array.elements.length > 100) return null;
  const result: Array<{ prefix: string; target: string }> = [];
  for (const element of array.elements) {
    if (!element || element.type !== 'ObjectExpression') return null;
    const properties = new Map<string, Node>();
    for (const prop of (element as ObjectExpression).properties) {
      if (prop.type !== 'ObjectProperty' || prop.computed) return null;
      const key = prop.key.type === 'Identifier' ? prop.key.name : prop.key.type === 'StringLiteral' ? prop.key.value : null;
      if (key === null || properties.has(key)) return null;
      properties.set(key, prop.value);
    }
    const p = properties.get(prefix.property.name);
    const t = properties.get(target.property.name);
    if (p?.type !== 'StringLiteral' || !p.value.startsWith('/') || t?.type !== 'Identifier') return null;
    const routerBinding = declarationScope.getBinding(t.name);
    if (!routerBinding?.constant || path.scope.getBinding(t.name) !== routerBinding) return null;
    result.push({ prefix: p.value, target: t.name });
  }
  return result;
}
