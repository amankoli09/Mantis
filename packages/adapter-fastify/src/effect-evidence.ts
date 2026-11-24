import type { File, Node } from '@babel/types';
import traverseModule, { type Binding, type TraverseOptions } from '@babel/traverse';
import type { Endpoint } from '@mantis/core';
const traverse = (typeof traverseModule === 'function' ? traverseModule : traverseModule.default) as unknown as (node: Node, options: TraverseOptions) => void;
const writes = new Set(['writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'copyFile', 'copyFileSync', 'mkdir', 'mkdirSync', 'rename', 'renameSync']);
const destructive = new Set(['unlink', 'unlinkSync', 'rm', 'rmSync', 'rmdir', 'rmdirSync']);
const writeMethods = new Set(['POST', 'PUT', 'PATCH', 'INSERT', 'UPDATE']);
const destructiveMethods = new Set(['DELETE', 'DROP', 'TRUNCATE']);

function importSource(binding: Binding | undefined): string | undefined {
  const parent = binding?.path?.parentPath;
  return (binding?.constant && (binding.path?.isImportDefaultSpecifier?.() || binding.path?.isImportNamespaceSpecifier?.() || binding.path?.isImportSpecifier?.()) && parent?.isImportDeclaration?.() && parent.node.importKind !== 'type' && (!binding.path.isImportSpecifier() || binding.path.node.importKind !== 'type')) ? parent.node.source.value : undefined;
}

function importedName(binding: Binding | undefined): string | undefined {
  if (!binding?.path?.isImportSpecifier?.()) return undefined;
  const imported = binding.path.node.imported;
  return imported.type === 'Identifier' ? imported.name : imported.value;
}

/** Upgrade effects only for proven Node filesystem bindings; otherwise retain unknown. */
export function applyEffectEvidence(ast: File, handler: Node | undefined, endpoint: Endpoint, file: string): void {
  if (!handler) return;
  traverse(ast, {
    Function(p) {
      if (p.node !== handler) return;
      p.traverse({
        Function(q) { q.skip(); },
        CallExpression(q) {
          const callee = q.node.callee;
          const record = (effect: 'write' | 'destructive', signal: string) => {
            if (endpoint.effect === 'destructive' && effect === 'write') return;
            endpoint.effect = effect;
            endpoint.effectEvidence = {filePath:file,line:q.node.loc?.start.line ?? 1,signal};
          };
          const optionsMethod = (node: typeof q.node.arguments[number] | undefined): string | undefined => {
            if (node?.type !== 'ObjectExpression' || node.properties.some(property => property.type !== 'ObjectProperty' || property.computed)) return undefined;
            const property = node.properties.find(property => property.type === 'ObjectProperty' && ((property.key.type === 'Identifier' && property.key.name === 'method') || (property.key.type === 'StringLiteral' && property.key.value === 'method')));
            return property?.type === 'ObjectProperty' && property.value.type === 'StringLiteral' ? property.value.value.toUpperCase() : undefined;
          };
          const effectForMethod = (method: string | undefined): 'write' | 'destructive' | undefined => destructiveMethods.has(method ?? '') ? 'destructive' : writeMethods.has(method ?? '') ? 'write' : undefined;
          if (callee.type === 'Identifier' && callee.name === 'fetch' && !q.scope.getBinding('fetch')) {
            const options = q.node.arguments[1];
            if (options?.type === 'ObjectExpression' && options.properties.every(p => p.type === 'ObjectProperty' && !p.computed)) {
              const methods = options.properties.filter(p => p.type === 'ObjectProperty' && (p.key.type === 'Identifier' && p.key.name === 'method' || p.key.type === 'StringLiteral' && p.key.value === 'method'));
              const method = methods.length === 1 && methods[0]?.type === 'ObjectProperty' && methods[0].value.type === 'StringLiteral' ? methods[0].value.value.toUpperCase() : undefined;
              const effect = method === 'DELETE' ? 'destructive' : method && ['POST','PUT','PATCH'].includes(method) ? 'write' : undefined;
              if (effect && !(endpoint.effect === 'destructive' && effect === 'write')) {
                endpoint.effect = effect;
                endpoint.effectEvidence = {filePath:file,line:q.node.loc?.start.line ?? 1,signal:`fetch:${method}`};
              }
            }
          }
          // Network clients are recognized only through a direct, unchanged package import.
          if (callee.type === 'Identifier') {
            const binding = q.scope.getBinding(callee.name);
            if (importSource(binding) === 'undici' && importedName(binding) === 'request') {
              const method = optionsMethod(q.node.arguments[1]);
              const effect = effectForMethod(method);
              if (effect) record(effect, `undici:${method}`);
            }
          }
          if (callee.type === 'MemberExpression' && !callee.computed && callee.object.type === 'Identifier' && callee.property.type === 'Identifier') {
            const binding = q.scope.getBinding(callee.object.name);
            const source = importSource(binding);
            const method = callee.property.name.toUpperCase();
            const effect = effectForMethod(method);
            if (effect && source === 'axios') record(effect, `axios:${callee.property.name}`);
            if (effect && source === 'got') record(effect, `got:${callee.property.name}`);
            if ((source === 'node:http' || source === 'http' || source === 'node:https' || source === 'https') && callee.property.name === 'request') {
              const requestMethod = optionsMethod(q.node.arguments[1]);
              const requestEffect = effectForMethod(requestMethod);
              if (requestEffect) record(requestEffect, `${source}:${requestMethod}`);
            }
          }
          // Only trust a directly constructed client from an unmodified named import.
          if (callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier' && callee.object.type === 'MemberExpression' && !callee.object.computed && callee.object.object.type === 'Identifier' && callee.object.property.type === 'Identifier') {
            const client = q.scope.getBinding(callee.object.object.name);
            const init = client?.constant && client.path.isVariableDeclarator() ? client.path.node.init : undefined;
            const constructor = init?.type === 'NewExpression' && init.callee.type === 'Identifier' ? q.scope.getBinding(init.callee.name) : undefined;
            const imported = constructor?.constant && constructor.path.isImportSpecifier() && constructor.path.node.imported.type === 'Identifier' && constructor.path.node.imported.name === 'PrismaClient' && constructor.path.node.importKind !== 'type' && constructor.path.parentPath?.isImportDeclaration() && constructor.path.parentPath.node.importKind !== 'type' && constructor.path.parentPath.node.source.value === '@prisma/client';
            const method = callee.property.name;
            const effect = ['delete','deleteMany'].includes(method) ? 'destructive' : ['create','createMany','createManyAndReturn','update','updateMany','upsert'].includes(method) ? 'write' : undefined;
            if (imported && effect && !(endpoint.effect === 'destructive' && effect === 'write')) {
              endpoint.effect = effect;
              endpoint.effectEvidence = {filePath:file,line:q.node.loc?.start.line ?? 1,signal:`@prisma/client.${callee.object.property.name}.${method}`};
            }
          }
          // Database and delivery clients have a constrained constructor/factory proof.
          if (callee.type === 'MemberExpression' && !callee.computed && callee.object.type === 'Identifier' && callee.property.type === 'Identifier') {
            const receiver = q.scope.getBinding(callee.object.name);
            const init = receiver?.constant && receiver.path.isVariableDeclarator() ? receiver.path.node.init : undefined;
            const constructor = init?.type === 'NewExpression' && init.callee.type === 'Identifier' ? q.scope.getBinding(init.callee.name) : undefined;
            const constructorSource = importSource(constructor);
            const constructorName = importedName(constructor);
            if (constructorSource === 'pg' && ['Pool', 'Client'].includes(constructorName ?? '') && callee.property.name === 'query') {
              const sql = q.node.arguments[0]?.type === 'StringLiteral' ? q.node.arguments[0].value.trim().split(/\s+/)[0]?.toUpperCase() : undefined;
              const effect = effectForMethod(sql);
              if (effect) record(effect, `pg:query:${sql!.toLowerCase()}`);
            }
            if (constructorSource === 'bullmq' && constructorName === 'Queue' && callee.property.name === 'add') record('write', 'bullmq:Queue.add');
            if (callee.property.name === 'sendMail' && init?.type === 'CallExpression' && init.callee.type === 'MemberExpression' && !init.callee.computed && init.callee.object.type === 'Identifier' && init.callee.property.type === 'Identifier' && init.callee.property.name === 'createTransport' && importSource(receiver?.path.scope.getBinding(init.callee.object.name)) === 'nodemailer') record('write', 'nodemailer.sendMail');
          }
          let method: string | undefined;
          let moduleName: string | undefined;
          if (callee.type === 'Identifier') {
            const binding = q.scope.getBinding(callee.name);
            if (binding?.constant && binding.path.isImportSpecifier() && binding.path.parentPath?.isImportDeclaration() && binding.path.parentPath.node.importKind !== 'type' && binding.path.node.importKind !== 'type') {
              method = binding.path.node.imported.type === 'Identifier' ? binding.path.node.imported.name : binding.path.node.imported.value;
              moduleName = binding.path.parentPath.node.source.value;
            }
          } else if (callee.type === 'MemberExpression' && !callee.computed && callee.object.type === 'Identifier' && callee.property.type === 'Identifier') {
            const binding = q.scope.getBinding(callee.object.name);
            if (binding?.constant && (binding.path.isImportNamespaceSpecifier() || binding.path.isImportDefaultSpecifier()) && binding.path.parentPath?.isImportDeclaration() && binding.path.parentPath.node.importKind !== 'type') {
              method = callee.property.name;
              moduleName = binding.path.parentPath.node.source.value;
            }
          }
          if (!method || !moduleName || !['node:fs','fs','node:fs/promises','fs/promises'].includes(moduleName)) return;
          const effect = destructive.has(method) ? 'destructive' : writes.has(method) ? 'write' : undefined;
          if (!effect || (endpoint.effect === 'destructive' && effect === 'write')) return;
          endpoint.effect = effect;
          endpoint.effectEvidence = {filePath:file,line:q.node.loc?.start.line ?? 1,signal:`${moduleName}.${method}`};
        },
      });
      p.skip();
    },
  });
}
