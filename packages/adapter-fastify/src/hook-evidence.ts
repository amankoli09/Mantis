import type { File, Node, ObjectExpression } from '@babel/types';
import traverseModule, { type Binding, type TraverseOptions } from '@babel/traverse';
import { createDiagnostic, type Diagnostic, type Endpoint } from '@mantis/core';
const traverse = (typeof traverseModule === 'function' ? traverseModule : traverseModule.default) as unknown as (node: Node, options: TraverseOptions) => void;
const stages = ['onRequest', 'preValidation', 'preHandler'];
function field(object: ObjectExpression, name: string): Node | undefined {
  const value = object.properties.find(p => p.type === 'ObjectProperty' && !p.computed && ((p.key.type === 'Identifier' && p.key.name === name) || (p.key.type === 'StringLiteral' && p.key.value === name)));
  return value?.type === 'ObjectProperty' ? value.value : undefined;
}
/** Record hook scope and lifecycle order. Hook presence alone does not establish auth. */
export function applyHookEvidence(ast: File, binding: Binding, options: ObjectExpression | undefined, endpoint: Endpoint, file: string, diagnostics: Diagnostic[], parents: Map<Binding, Binding>, registrationOrder: Map<Binding, number>): void {
  const ancestors: Binding[] = [];
  const seen = new Set<Binding>();
  let cursor: Binding | undefined = binding;
  while (cursor && !seen.has(cursor)) { seen.add(cursor); ancestors.unshift(cursor); cursor = parents.get(cursor); }
  const jwtScopes = new Set<Binding>();
  const bearerScopes = new Set<Binding>();
  let overriddenBearer = false;
  let overriddenVerifier = false;
  const hooks: Array<{ stage: string; value: Node; scope: number; order: number[] }> = [];
  traverse(ast, {
    AssignmentExpression(p) {
      const left = p.node.left;
      if (left.type === 'MemberExpression' && ((!left.computed && left.property.type === 'Identifier' && left.property.name === 'verifyBearerAuth') || (left.computed && left.property.type === 'StringLiteral' && left.property.value === 'verifyBearerAuth'))) overriddenBearer = true;
      if (left.type === 'MemberExpression' && ((!left.computed && left.property.type === 'Identifier' && left.property.name === 'jwtVerify') || (left.computed && left.property.type === 'StringLiteral' && left.property.value === 'jwtVerify'))) overriddenVerifier = true;
    },
    CallExpression(p) {
      const call = p.node;
      if (call.callee.type !== 'MemberExpression' || call.callee.computed || call.callee.object.type !== 'Identifier' || call.callee.property.type !== 'Identifier') return;
      const receiverBinding = p.scope.getBinding(call.callee.object.name);
      if (receiverBinding && ancestors.includes(receiverBinding) && call.callee.property.name === 'decorate' && call.arguments[0]?.type === 'StringLiteral' && call.arguments[0].value === 'verifyBearerAuth') overriddenBearer = true;
      if (receiverBinding && ancestors.includes(receiverBinding) && call.callee.property.name === 'decorateRequest' && call.arguments[0]?.type === 'StringLiteral' && call.arguments[0].value === 'jwtVerify') overriddenVerifier = true;
      if (receiverBinding && ancestors.includes(receiverBinding) && call.callee.property.name === 'register' && call.arguments[0]?.type === 'Identifier') {
        const plugin = p.scope.getBinding(call.arguments[0].name);
        const options = call.arguments[1];
        const simpleOptions = options?.type === 'ObjectExpression' && options.properties.every(item => item.type === 'ObjectProperty' && !item.computed && ((item.key.type === 'Identifier' && item.key.name === 'secret') || (item.key.type === 'StringLiteral' && item.key.value === 'secret')));
        const unconditional = !p.findParent(q => q.isIfStatement() || q.isLoop() || q.isConditionalExpression() || q.isLogicalExpression() || q.isTryStatement()) && (receiverBinding.kind === 'param' ? p.getFunctionParent()?.node === receiverBinding.scope.path.node : !p.getFunctionParent());
        if (unconditional && p.parentPath.isAwaitExpression() && plugin?.constant && plugin.path.isImportDefaultSpecifier() && plugin.path.parentPath?.isImportDeclaration() && plugin.path.parentPath.node.importKind !== 'type' && plugin.path.parentPath.node.source.value === '@fastify/bearer-auth' && options?.type === 'ObjectExpression' && options.properties.length === 2 && options.properties.every(item => item.type === 'ObjectProperty' && !item.computed)) {
          const keys = field(options, 'keys'); const addHook = field(options, 'addHook');
          if (addHook?.type === 'BooleanLiteral' && !addHook.value && keys?.type === 'NewExpression' && keys.callee.type === 'Identifier' && keys.callee.name === 'Set' && !p.scope.getBinding('Set') && keys.arguments.length === 1 && keys.arguments[0]?.type === 'ArrayExpression' && keys.arguments[0].elements.length > 0 && keys.arguments[0].elements.every(item => item?.type === 'StringLiteral' && item.value.length > 0)) bearerScopes.add(receiverBinding);
        }
        if (simpleOptions && unconditional && plugin?.constant && plugin.path.isImportDefaultSpecifier() && plugin.path.parentPath?.isImportDeclaration() && plugin.path.parentPath.node.importKind !== 'type' && plugin.path.parentPath.node.source.value === '@fastify/jwt') jwtScopes.add(receiverBinding);
      }
      if (call.callee.property.name !== 'addHook') return;
      const receiver = p.scope.getBinding(call.callee.object.name);
      const scope = receiver ? ancestors.indexOf(receiver) : -1;
      if (scope < 0 || call.arguments[0]?.type !== 'StringLiteral' || !stages.includes(call.arguments[0].value)) return;
      const value = call.arguments[1];
      if (!value || value.type === 'SpreadElement' || value.type === 'ArgumentPlaceholder') return;
      // Unknown control flow cannot establish a hook in the applicable scope.
      if (p.findParent(q => q.isIfStatement() || q.isLoop() || q.isConditionalExpression() || q.isLogicalExpression() || q.isTryStatement()) || (receiver?.kind === 'param' ? p.getFunctionParent()?.node !== receiver.scope.path.node : !!p.getFunctionParent())) {
        diagnostics.push(createDiagnostic('MT-R005', {feature: 'conditional or deferred hook registration has unresolved scope'}, {file, line: call.loc?.start.line ?? 1})); return;
      }
      const lineage = ancestors.slice(1, scope + 1).map(ancestor => registrationOrder.get(ancestor) ?? 0);
      hooks.push({stage: call.arguments[0].value, value, scope, order: [...lineage, call.start ?? 0]});
    },
  });
  if (options) for (const stage of stages) {
    const value = field(options, stage);
    if (value) hooks.push({stage, value, scope: ancestors.length, order: [Infinity, value.start ?? 0]});
  }
  hooks.sort((a,b) => {
    const stage = stages.indexOf(a.stage) - stages.indexOf(b.stage);
    if (stage) return stage;
    for (let i = 0; i < Math.max(a.order.length, b.order.length); i++) {
      const left = a.order[i] ?? -1, right = b.order[i] ?? -1;
      if (left !== right) return left < right ? -1 : 1;
    }
    return 0;
  });
  for (const hook of hooks) {
    const values = hook.value.type === 'ArrayExpression' ? hook.value.elements : [hook.value];
    for (const value of values) {
      if (!value) continue;
      let name = value.type === 'Identifier' ? value.name : value.type === 'FunctionExpression' && value.id ? value.id.name : value.type === 'MemberExpression' && !value.computed && value.property.type === 'Identifier' ? value.property.name : 'anonymous';
      if (value.type === 'SpreadElement' || value.type === 'CallExpression') {
        name = 'unresolved';
        diagnostics.push(createDiagnostic('MT-R005', {feature: 'hook expression cannot be resolved without execution'}, {file, line: value.loc?.start.line ?? 1}));
      }
      if (!overriddenVerifier && jwtScopes.size > 0 && (value.type === 'ArrowFunctionExpression' || value.type === 'FunctionExpression') && value.async && value.params[0]?.type === 'Identifier') {
        const parameter = value.params[0].name;
        const expressions = value.body.type === 'BlockStatement' ? value.body.body.flatMap(statement => statement.type === 'ExpressionStatement' ? [statement.expression] : statement.type === 'ReturnStatement' && statement.argument ? [statement.argument] : []) : [value.body];
        const verifies = (value.body.type !== 'BlockStatement' || value.body.body.length === 1) && expressions.some(expression => {
          if (expression.type !== 'AwaitExpression' || expression.argument.type !== 'CallExpression') return false;
          const call = expression.argument;
          return call.arguments.length === 0 && call.callee.type === 'MemberExpression' && !call.callee.computed && call.callee.object.type === 'Identifier' && call.callee.object.name === parameter && call.callee.property.type === 'Identifier' && call.callee.property.name === 'jwtVerify';
        });
        if (verifies) endpoint.auth = {type:'bearer', details:'Awaited Fastify JWT verification in a scoped hook', evidence:{filePath:file,line:value.loc?.start.line ?? 1,signal:'@fastify/jwt + awaited request.jwtVerify()'}};
      }
      if (!overriddenBearer && hook.scope === ancestors.length && value.type === 'MemberExpression' && !value.computed && value.object.type === 'Identifier' && value.property.type === 'Identifier' && value.property.name === 'verifyBearerAuth' && value.object.name === binding.identifier.name && bearerScopes.has(binding)) {
        endpoint.auth = {type:'bearer',details:'Fastify bearer authentication route hook',evidence:{filePath:file,line:value.loc?.start.line ?? 1,signal:'@fastify/bearer-auth + verifyBearerAuth'}};
      }
      endpoint.middleware.push({name: `${hook.stage}:${name}`, provenance: {kind: 'declared', filePath: file, line: value.loc?.start.line ?? 1, column: value.loc?.start.column ?? 0}});
    }
  }
}
