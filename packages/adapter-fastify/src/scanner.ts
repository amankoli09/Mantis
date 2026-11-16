import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';
import traverseModule, { type Binding, type NodePath, type TraverseOptions } from '@babel/traverse';
import type { CallExpression, Node, ObjectExpression } from '@babel/types';
import { createDiagnostic, generateEndpointId, sortEndpoints, type ApiModel, type Diagnostic, type Endpoint, type HttpMethod } from '@mantis/core';

type TraverseFn = (parent: Node | Node[], options?: TraverseOptions) => void;
const traverse: TraverseFn = typeof traverseModule === 'function' ? traverseModule as unknown as TraverseFn : (traverseModule as unknown as { default: TraverseFn }).default;
const methods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']);
type Route = { endpoint: Endpoint; headEnabled: boolean };

async function filesIn(root: string, dir = ''): Promise<string[]> {
  const result: string[] = [];
  for (const entry of (await fs.readdir(path.join(root, dir), { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory() && !['node_modules', '.git', 'dist', 'build', 'coverage', '.worktrees'].includes(entry.name)) result.push(...await filesIn(root, relative));
    else if (entry.isFile() && /\.(?:[cm]?js|[cm]?ts)$/.test(entry.name) && !/\.d\.[cm]?ts$/.test(entry.name)) result.push(relative);
  }
  return result;
}

function property(object: ObjectExpression | null | undefined, name: string): Node | undefined {
  const item = object?.properties.find(p => p.type === 'ObjectProperty' && !p.computed && ((p.key.type === 'Identifier' && p.key.name === name) || (p.key.type === 'StringLiteral' && p.key.value === name)));
  return item?.type === 'ObjectProperty' ? item.value : undefined;
}

function resolveString(node: Node | null | undefined, scope: NodePath['scope'], visited = new Set<Binding>()): string | undefined {
  if (!node) return undefined;
  if (node.type === 'StringLiteral') return node.value;
  if (node.type === 'TSAsExpression' || node.type === 'TSTypeAssertion') return resolveString(node.expression, scope, visited);
  if (node.type === 'Identifier') {
    const binding = scope.getBinding(node.name);
    if (!binding || !binding.constant || binding.kind !== 'const' || visited.has(binding) || !binding.path.isVariableDeclarator()) return undefined;
    visited.add(binding);
    return resolveString(binding.path.node.init, binding.path.scope, visited);
  }
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const left = resolveString(node.left, scope, new Set(visited));
    const right = resolveString(node.right, scope, new Set(visited));
    return left === undefined || right === undefined ? undefined : left + right;
  }
  if (node.type === 'TemplateLiteral') {
    let value = node.quasis[0]?.value.cooked ?? '';
    for (let i = 0; i < node.expressions.length; i++) {
      const part = resolveString(node.expressions[i], scope, new Set(visited));
      if (part === undefined) return undefined;
      value += part + (node.quasis[i + 1]?.value.cooked ?? '');
    }
    return value;
  }
  return undefined;
}

export async function scanFastify(root: string): Promise<ApiModel> {
  const absoluteRoot = path.resolve(root);
  const rootDisplay = path.relative(process.cwd(), absoluteRoot).split(path.sep).join('/') || '.';
  let projectName = path.basename(absoluteRoot);
  try { projectName = (JSON.parse(await fs.readFile(path.join(absoluteRoot, 'package.json'), 'utf8')) as { name?: string }).name || projectName; } catch { /* optional manifest */ }
  const routes: Route[] = [];
  const diagnostics: Diagnostic[] = [];
  diagnostics.push(createDiagnostic('MT-R005', { feature: 'Fastify route discovery is incomplete: plugin registrations and dynamic declarations may hide routes' }, { file: rootDisplay }));
  for (const file of await filesIn(absoluteRoot)) {
    const source = await fs.readFile(path.join(absoluteRoot, file), 'utf8');
    const display = path.join(rootDisplay, file).split(path.sep).join('/');
    let ast;
    try { ast = parse(source, { sourceType: 'unambiguous', plugins: ['typescript', 'jsx'] }); }
    catch (error) { diagnostics.push(createDiagnostic('MT-P001', { file: display, reason: (error as Error).message })); continue; }
    const factories = new Set<Binding>();
    const instances = new Map<Binding, boolean | undefined>();
    const pluginContexts = new Map<Binding, { prefix: string; chain: Array<{ filePath: string; line: number }>; functionNode: Node }>();
    traverse(ast, {
      ImportDeclaration(p) { if (p.node.source.value === 'fastify') for (const s of p.node.specifiers) if (s.type === 'ImportDefaultSpecifier' || s.type === 'ImportNamespaceSpecifier' || (s.type === 'ImportSpecifier' && s.imported.type === 'Identifier' && s.imported.name === 'fastify')) { const b = p.scope.getBinding(s.local.name); if (b) factories.add(b); } },
      VariableDeclarator(p) {
        if (p.node.id.type !== 'Identifier' || p.node.init?.type !== 'CallExpression') return;
        const init = p.node.init;
        if (init.callee.type === 'Identifier' && init.callee.name === 'require' && init.arguments[0]?.type === 'StringLiteral' && init.arguments[0].value === 'fastify') { const b = p.scope.getBinding(p.node.id.name); if (b) factories.add(b); }
      },
    });
    traverse(ast, {
      VariableDeclarator(p) {
        if (p.node.id.type !== 'Identifier' || p.node.init?.type !== 'CallExpression') return;
        const call = p.node.init;
        const factory = call.callee.type === 'Identifier' ? p.scope.getBinding(call.callee.name) : undefined;
        const directRequire = call.callee.type === 'CallExpression' && call.callee.callee.type === 'Identifier' && call.callee.callee.name === 'require' && call.callee.arguments[0]?.type === 'StringLiteral' && call.callee.arguments[0].value === 'fastify';
        if ((!factory || !factories.has(factory)) && !directRequire) return;
        const binding = p.scope.getBinding(p.node.id.name);
        const options = call.arguments[0];
        const value = options?.type === 'ObjectExpression' ? property(options, 'exposeHeadRoutes') : undefined;
        const hasSpread = options?.type === 'ObjectExpression' && options.properties.some(item => item.type === 'SpreadElement');
        const enabled = !options || (options.type === 'ObjectExpression' && !value && !hasSpread) ? true : value?.type === 'BooleanLiteral' && !hasSpread ? value.value : undefined;
        if (binding) instances.set(binding, enabled);
      },
    });
    // Resolve only uniquely referenced local functions registered at the top level.
    // Const initializers must occur before registration; other forms remain diagnostic.
    const resolvedNamedRegistrations = new WeakSet<CallExpression>();
    traverse(ast, {
      CallExpression(p: NodePath<CallExpression>) {
        const call = p.node;
        if (call.callee.type !== 'MemberExpression' || call.callee.computed || call.callee.property.type !== 'Identifier' || call.callee.property.name !== 'register' || call.callee.object.type !== 'Identifier' || p.getFunctionParent()) return;
        const instance = p.scope.getBinding(call.callee.object.name);
        if (!instance || !instances.has(instance) || call.arguments[0]?.type !== 'Identifier') return;
        const plugin = p.scope.getBinding(call.arguments[0].name);
        if (!plugin?.constant || plugin.referencePaths.length !== 1) return;
        const declaration = plugin.path;
        const fn = declaration.isFunctionDeclaration() ? declaration : declaration.isVariableDeclarator() && plugin.kind === 'const' && (declaration.node.end ?? Infinity) < (call.start ?? -1) ? declaration.get('init') : undefined;
        if (!fn || !(fn.isFunctionDeclaration() || fn.isFunctionExpression() || fn.isArrowFunctionExpression())) return;
        if (fn.node.params[0]?.type !== 'Identifier') return;
        const child = fn.scope.getBinding(fn.node.params[0].name);
        const options = call.arguments[1];
        if (!child?.constant || (options && options.type !== 'ObjectExpression')) return;
        if (options?.type === 'ObjectExpression' && options.properties.some(item => item.type !== 'ObjectProperty' || item.computed)) return;
        const prefixNode = options?.type === 'ObjectExpression' ? property(options, 'prefix') : undefined;
        const prefix = prefixNode ? resolveString(prefixNode, p.scope) : '';
        if (prefix === undefined || (prefix !== '' && !prefix.startsWith('/')) || p.findParent(parent => parent.isIfStatement() || parent.isConditionalExpression() || parent.isLogicalExpression() || parent.isSwitchCase() || parent.isTryStatement() || parent.isLoop())) return;
        instances.set(child, instances.get(instance));
        pluginContexts.set(child, { prefix, chain: [{ filePath: display, line: call.loc?.start.line ?? 1 }], functionNode: fn.node });
        resolvedNamedRegistrations.add(call);
      },
    });
    traverse(ast, {
      CallExpression(p: NodePath<CallExpression>) {
        const call = p.node;
        if (call.callee.type !== 'MemberExpression' || call.callee.computed || call.callee.object.type !== 'Identifier' || call.callee.property.type !== 'Identifier') return;
        const method = call.callee.property.name.toUpperCase();
        const binding = p.scope.getBinding(call.callee.object.name);
        const currentContext = binding ? pluginContexts.get(binding) : undefined;
        if (currentContext && p.getFunctionParent()?.node !== currentContext.functionNode && (methods.has(method) || method === 'REGISTER' || method === 'ROUTE' || method === 'ALL')) {
          diagnostics.push(createDiagnostic('MT-R005', { feature: 'nested function may contain routes not included in this scan' }, { file: display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
          return;
        }
        if (method === 'REGISTER' && binding && instances.has(binding)) {
          if (resolvedNamedRegistrations.has(call)) return;
          const plugin = p.get('arguments')[0];
          const options = call.arguments[1];
          const parent = pluginContexts.get(binding);
          const prefixNode = options?.type === 'ObjectExpression' ? property(options, 'prefix') : undefined;
          const hasSpread = options?.type === 'ObjectExpression' && options.properties.some(item => item.type !== 'ObjectProperty' || item.computed);
          const prefix = prefixNode ? resolveString(prefixNode, p.scope) : '';
          const conditional = p.findParent(parentPath => parentPath.isIfStatement() || parentPath.isConditionalExpression() || parentPath.isLogicalExpression() || parentPath.isSwitchCase() || parentPath.isTryStatement() || parentPath.isLoop());
          if (plugin && (plugin.isFunctionExpression() || plugin.isArrowFunctionExpression()) && plugin.node.params[0]?.type === 'Identifier' && (!options || options.type === 'ObjectExpression') && !hasSpread && prefix !== undefined && (prefix === '' || prefix.startsWith('/')) && !conditional) {
            const child = plugin.scope.getBinding(plugin.node.params[0].name);
            if (child?.constant) {
              instances.set(child, instances.get(binding));
              pluginContexts.set(child, { prefix: `${parent?.prefix ?? ''}${prefix}`, chain: [...(parent?.chain ?? []), { filePath: display, line: call.loc?.start.line ?? 1 }], functionNode: plugin.node });
              return;
            }
          }
          diagnostics.push(createDiagnostic('MT-R005', { feature: 'plugin registration may contain routes not included in this scan' }, { file: display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
          return;
        }
        if (!methods.has(method) && method !== 'ROUTE' && method !== 'ALL') return;
        if (!binding || !instances.has(binding)) {
          if (factories.size > 0) diagnostics.push(createDiagnostic('MT-R005', { feature: 'route receiver cannot be resolved; routes may be missing' }, { file: display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
          return;
        }
        const line = call.loc?.start.line ?? 1;
        const column = call.loc?.start.column ?? 0;
        const warn = (feature: string) => diagnostics.push(createDiagnostic('MT-R005', { feature }, { file: display, line, column }));
        const obj = method === 'ROUTE' && call.arguments[0]?.type === 'ObjectExpression' ? call.arguments[0] : undefined;
        const pathNode = obj ? property(obj, 'url') ?? property(obj, 'path') : call.arguments[0];
        const methodNode = obj ? property(obj, 'method') : undefined;
        let routeMethods: string[] = method === 'ALL' ? [...methods] : [method];
        if (method === 'ALL') warn('all() also registers QUERY and TRACE, which the model cannot represent');
        if (method === 'ROUTE') {
          const nodes = methodNode?.type === 'ArrayExpression' ? methodNode.elements : [methodNode];
          routeMethods = nodes.map(n => resolveString(n, p.scope)?.toUpperCase()).filter((v): v is string => !!v && methods.has(v));
          if (!obj || !nodes.length || routeMethods.length !== nodes.length) warn('dynamic or unsupported route method');
        }
        if (!pathNode || pathNode.type === 'SpreadElement' || pathNode.type === 'ArgumentPlaceholder') { warn('missing or dynamic route path'); return; }
        const resolved = resolveString(pathNode, p.scope);
        const raw = source.slice(pathNode.start ?? 0, pathNode.end ?? 0);
        const localPath = resolved ?? `/<${raw.replace(/\s+/g, ' ').slice(0, 60)}>`;
        const context = pluginContexts.get(binding);
        const options = obj ?? (call.arguments[1]?.type === 'ObjectExpression' ? call.arguments[1] : undefined);
        const hasSpread = options?.properties.some(item => item.type !== 'ObjectProperty' || item.computed) ?? false;
        let routePaths = [`${context?.prefix ?? ''}${localPath}` || '/'];
        if (context?.prefix && context.prefix.endsWith('/')) {
          warn('plugin root or trailing-slash prefix behaviour is not yet resolved; routes may be missing');
          return;
        }
        if (context?.prefix && localPath === '/') {
          const modeNode = property(options, 'prefixTrailingSlash');
          const mode = modeNode ? resolveString(modeNode, p.scope) : 'both';
          if (hasSpread || !mode || !['both', 'slash', 'no-slash'].includes(mode)) {
            warn('plugin root slash mode cannot be resolved; routes may be missing');
            return;
          }
          if (mode === 'both') warn('plugin root alias with a trailing slash shares a normalized endpoint ID and is not represented separately');
          routePaths = [mode === 'slash' ? `${context.prefix}/` : context.prefix];
        }
        const special = routePaths.some(routePath => /\*|:[^/]+\(/.test(routePath));
        if (hasSpread) warn('route options contain a spread whose values cannot be resolved');
        const localHead = property(options, 'exposeHeadRoute');
        const globalHead = instances.get(binding);
        const head = hasSpread ? undefined : localHead?.type === 'BooleanLiteral' ? localHead.value : localHead ? undefined : globalHead;
        if (head === undefined && routeMethods.includes('GET')) warn('dynamic exposeHeadRoute option');
        if (resolved === undefined) diagnostics.push(createDiagnostic('MT-R003', { rawExpression: raw }, { file: display, line, column }));
        if (special) warn('wildcard or regex path matching is not represented by the model');
        const conditional = p.findParent(parent => parent.isIfStatement() || parent.isConditionalExpression() || parent.isLoop());
        if (conditional) warn('conditional or loop route registration may not execute');
        const handler = obj ? property(obj, 'handler') : call.arguments[call.arguments.length - 1];
        let handlerNode: Node | undefined;
        if (handler?.type === 'FunctionExpression' || handler?.type === 'ArrowFunctionExpression') handlerNode = handler;
        else if (handler?.type === 'Identifier') {
          const handlerBinding = p.scope.getBinding(handler.name);
          if (handlerBinding?.path.isFunctionDeclaration()) handlerNode = handlerBinding.path.node;
          else if (handlerBinding?.constant && handlerBinding.path.isVariableDeclarator()) {
            const init = handlerBinding.path.node.init;
            if (init?.type === 'FunctionExpression' || init?.type === 'ArrowFunctionExpression') handlerNode = init;
          }
        }
        if (!handlerNode) {
          diagnostics.push(createDiagnostic('MT-I001', { reason: 'Fastify handler could not be statically resolved' }, { file: display, line, column }));
        }
        const handlerLocation = handlerNode?.loc?.start;
        for (const routeMethod of routeMethods) for (const routePath of routePaths) {
          const endpoint: Endpoint = { id: generateEndpointId(routeMethod, routePath), method: routeMethod as HttpMethod, path: routePath, ...(context ? { mountChain: context.chain } : {}), ...(handlerLocation ? { description: `Handler: ${display}:${handlerLocation.line}:${handlerLocation.column}` } : {}), auth: { type: 'unknown' }, effect: 'unknown', params: [...routePath.matchAll(/:([A-Za-z0-9_]+)/g)].map(match => ({ name: match[1]!, in: 'path', required: true, provenance: { kind: 'literal', filePath: display, line, column } })), responses: [], middleware: [], provenance: { kind: resolved === undefined ? 'unresolved' : pathNode.type === 'StringLiteral' ? 'literal' : 'resolved', filePath: display, line, column }, confidence: resolved === undefined || special || conditional || hasSpread ? 'uncertain' : 'confirmed', confidenceReason: resolved === undefined ? 'MT-R003' : special || conditional || hasSpread ? 'MT-R005' : null };
          routes.push({ endpoint, headEnabled: head === true });
        }
      },
    });
  }
  const declaredHeads = new Set(routes.filter(r => r.endpoint.method === 'HEAD').map(r => r.endpoint.path));
  const endpoints = routes.map(r => r.endpoint);
  for (const route of routes) if (route.endpoint.method === 'GET' && route.headEnabled && !declaredHeads.has(route.endpoint.path)) {
    declaredHeads.add(route.endpoint.path);
    endpoints.push({ ...route.endpoint, id: generateEndpointId('HEAD', route.endpoint.path), method: 'HEAD', provenance: { ...route.endpoint.provenance, kind: 'inferred' } });
  }
  const unique = new Map<string, Endpoint>();
  for (const endpoint of endpoints) {
    if (unique.has(endpoint.id)) {
      diagnostics.push(createDiagnostic('MT-R005', { feature: `duplicate route ${endpoint.id}; declarations cannot be represented uniquely` }, { file: endpoint.provenance.filePath, line: endpoint.provenance.line }));
    } else unique.set(endpoint.id, endpoint);
  }
  return { modelVersion: '1.2.0', project: { name: projectName, framework: 'fastify', language: 'javascript', root: rootDisplay }, endpoints: sortEndpoints([...unique.values()]), diagnostics };
}
