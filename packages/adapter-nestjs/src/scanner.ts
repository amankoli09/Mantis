import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';
import traverseModule, { type NodePath, type TraverseOptions } from '@babel/traverse';
import type { File, Node } from '@babel/types';
import { CONFIG_FILE_BYTES, createDiagnostic, generateEndpointId, readBoundedFile, sortEndpoints, type ApiModel, type Diagnostic, type Effect, type Endpoint, type HttpMethod, type RequestBodyDefinition } from '@mantis/core';
import { extractDtoSchema, findClassDeclaration, type SourceRecord } from './dto-extractor.js';
import { resolveClassMethodsWithInheritance } from './inheritance.js';
import { extractResponses } from './responses.js';

type Traverse = (node: Node | Node[], options: TraverseOptions) => void;
const traverse = (typeof traverseModule === 'function' ? traverseModule : traverseModule.default) as unknown as Traverse;
const http = new Map<string, HttpMethod[]>([
  ['Get', ['GET']], ['Post', ['POST']], ['Put', ['PUT']], ['Patch', ['PATCH']], ['Delete', ['DELETE']], ['Head', ['HEAD']], ['Options', ['OPTIONS']],
  ['All', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']],
]);

async function files(root: string, dir = '', result: string[] = []): Promise<string[]> {
  let entries: import('node:fs').Dirent[];
  try { entries = await fs.readdir(path.join(root, dir), { withFileTypes: true }); } catch { return result; }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory() && !['node_modules', '.git', 'dist', 'build', 'coverage', '.worktrees'].includes(entry.name)) await files(root, rel, result);
    else if (entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name) && !/\.d\.[cm]?tsx?$/.test(entry.name)) result.push(rel);
  }
  return result;
}
function location(file: string, node: Node) { return { filePath: file, line: node.loc?.start.line ?? 1, column: node.loc?.start.column ?? 0 }; }
function joinPath(...parts: string[]): string { const joined = parts.filter(Boolean).join('/').replace(/\/+/g, '/'); return `/${joined}`.replace(/\/{2,}/g, '/') || '/'; }
function decoratorName(node: Node): string | undefined {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'CallExpression') return decoratorName(node.callee);
  return undefined;
}
function decoratorArgument(node: Node, scope: NodePath['scope'], seen = new Set<string>()): string | undefined {
  if (node.type === 'StringLiteral') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0]?.value.cooked ?? '';
  if (node.type === 'TSAsExpression' || node.type === 'TSTypeAssertion') return decoratorArgument(node.expression, scope, seen);
  if (node.type === 'BinaryExpression' && node.operator === '+') { const left = decoratorArgument(node.left, scope, new Set(seen)); const right = decoratorArgument(node.right, scope, new Set(seen)); return left === undefined || right === undefined ? undefined : left + right; }
  if (node.type === 'Identifier' && !seen.has(node.name)) { const binding = scope.getBinding(node.name); if (!binding?.constant || !binding.path.isVariableDeclarator()) return undefined; seen.add(node.name); return binding.path.node.init ? decoratorArgument(binding.path.node.init, binding.path.scope, seen) : undefined; }
  return undefined;
}
function decoratorPaths(node: Node | undefined, scope: NodePath['scope']): string[] | undefined {
  if (!node) return [''];
  if (node.type === 'ArrayExpression') {
    const values = node.elements.map(element => element && element.type !== 'SpreadElement' ? decoratorArgument(element, scope) : undefined);
    return values.every((value): value is string => value !== undefined) ? values : undefined;
  }
  if (node.type === 'ObjectExpression') {
    const property = node.properties.find(item => item.type === 'ObjectProperty' && !item.computed && ((item.key.type === 'Identifier' && item.key.name === 'path') || (item.key.type === 'StringLiteral' && item.key.value === 'path')));
    return property?.type === 'ObjectProperty' ? decoratorPaths(property.value as Node, scope) : undefined;
  }
  const value = decoratorArgument(node, scope);
  return value === undefined ? undefined : [value];
}
function inferredEffect(member: Node, ast: File, filePath: string): Pick<Endpoint, 'effect' | 'effectEvidence'> {
  // HTTP verbs are intent, not proof of an effect.  Match the other adapters'
  // conservative rule: only source-level mutation evidence raises unknown.
  const baseline: Effect = 'unknown';
  let signal: { effect: Effect; signal: string; line: number } | undefined;
  const rank: { [key in Effect]: number } = { unknown: 0, read: 1, write: 2, destructive: 3 };
  traverse(ast, { ClassMethod(p) { if (p.node !== member) return; p.traverse({ CallExpression(call) {
    const callee = call.node.callee;
    const name = callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier' ? callee.property.name : undefined;
    if (!name) return;
    const effect: Effect | undefined = /^(delete|del|destroy|truncate|unlink|rm|remove)$/.test(name) ? 'destructive' : /^(create|insert|update|upsert|save|writeFile|appendFile|copyFile)$/.test(name) ? 'write' : undefined;
    if (effect && (!signal || rank[effect] > rank[signal.effect])) signal = { effect, signal: `call:${name}`, line: call.node.loc?.start.line ?? 1 };
  }}); }});
  const effect = signal && rank[signal.effect] >= rank[baseline] ? signal.effect : baseline;
  return signal && effect === signal.effect ? { effect, effectEvidence: { filePath, line: signal.line, signal: signal.signal } } : { effect };
}

/** Static, source-only NestJS controller scanner. It never imports application modules. */
export async function scanNestjs(root: string): Promise<ApiModel> {
  const absolute = path.resolve(root); const displayRoot = path.relative(process.cwd(), absolute).split(path.sep).join('/') || '.';
  let name = path.basename(absolute);
  try { name = (JSON.parse(await readBoundedFile(path.join(absolute, 'package.json'), 'manifest', CONFIG_FILE_BYTES)) as { name?: string }).name || name; } catch { /* fallback */ }
  const diagnostics: Diagnostic[] = [];
  const records: SourceRecord[] = [];
  for (const file of await files(absolute)) {
    const display = path.join(displayRoot, file).split(path.sep).join('/');
    try { const source = await readBoundedFile(path.join(absolute, file), 'source', CONFIG_FILE_BYTES); records.push({ file, display, source, ast: parse(source, { sourceType: 'unambiguous', plugins: ['typescript', 'jsx', 'decorators-legacy', 'classProperties'] }) }); }
    catch (error) { const e = error as Error & { loc?: { line: number; column: number } }; diagnostics.push(createDiagnostic('MT-P001', { file: display, reason: e.message }, { file: display, line: e.loc?.line ?? 1, column: e.loc?.column ?? 0 })); }
  }
  const endpoints: Endpoint[] = [];
  let globalPrefix = '';
  let globalPrefixLocation: { filePath: string; line: number } | undefined;
  for (const record of records) traverse(record.ast, { CallExpression(p) {
    const callee = p.node.callee;
    if (callee.type !== 'MemberExpression' || callee.computed || callee.property.type !== 'Identifier' || callee.property.name !== 'setGlobalPrefix') return;
    const argument = p.node.arguments[0] as Node | undefined;
    const resolved = argument ? decoratorArgument(argument, p.scope) : undefined;
    if (resolved === undefined) diagnostics.push(createDiagnostic('MT-R003', { rawExpression: argument ? record.source.slice(argument.start ?? 0, argument.end ?? 0) : 'missing global prefix' }, { ...location(record.display, p.node) }));
    else if (globalPrefix && globalPrefix !== resolved) diagnostics.push(createDiagnostic('MT-R003', { rawExpression: 'multiple NestJS global prefixes' }, { ...location(record.display, p.node) }));
    else { globalPrefix = resolved; globalPrefixLocation = { filePath: record.display, line: p.node.loc?.start.line ?? 1 }; }
  }});
  // A controller only becomes reachable when a statically declared Nest module
  // registers it.  Keep the legacy source-only fallback for partial projects
  // that contain no @Module declaration at all.
  const registeredControllers = new Set<string>();
  const moduleControllers = new Map<string, Set<string>>();
  const moduleImports = new Map<string, Set<string>>();
  const roots = new Set<string>();
  for (const record of records) traverse(record.ast, { CallExpression(p) {
    const callee = p.node.callee;
    if (callee.type === 'MemberExpression' && !callee.computed && callee.object.type === 'Identifier' && callee.object.name === 'NestFactory' && callee.property.type === 'Identifier' && callee.property.name === 'create' && p.node.arguments[0]?.type === 'Identifier') roots.add(p.node.arguments[0].name);
  }});
  let hasModuleDeclaration = false;
  for (const record of records) traverse(record.ast, { ClassDeclaration(p) {
    const moduleDecorator = p.node.decorators?.find(decorator => decoratorName(decorator.expression) === 'Module');
    if (!moduleDecorator) return;
    hasModuleDeclaration = true;
    const moduleName = p.node.id?.name;
    if (moduleName) { moduleControllers.set(moduleName, new Set()); moduleImports.set(moduleName, new Set()); }
    const expression = moduleDecorator.expression;
    const options = expression.type === 'CallExpression' ? expression.arguments[0] : undefined;
    if (!options || options.type !== 'ObjectExpression') {
      diagnostics.push(createDiagnostic('MT-R003', { rawExpression: options ? record.source.slice(options.start ?? 0, options.end ?? 0) : 'missing @Module options' }, { file: record.display, line: moduleDecorator.loc?.start.line ?? 1, column: moduleDecorator.loc?.start.column ?? 0 }));
      return;
    }
    for (const property of options.properties) {
      if (property.type !== 'ObjectProperty' || property.computed || property.key.type !== 'Identifier' || !['controllers', 'providers', 'imports'].includes(property.key.name)) continue;
      if (property.value.type !== 'ArrayExpression') {
        diagnostics.push(createDiagnostic('MT-R003', { rawExpression: record.source.slice(property.value.start ?? 0, property.value.end ?? 0) }, { file: record.display, line: property.loc?.start.line ?? 1, column: property.loc?.start.column ?? 0 }));
        continue;
      }
      for (const value of property.value.elements) {
        if (value?.type === 'Identifier') {
          if (property.key.name === 'controllers') registeredControllers.add(value.name);
          if (moduleName && property.key.name === 'controllers') moduleControllers.get(moduleName)?.add(value.name);
          if (moduleName && property.key.name === 'imports') moduleImports.get(moduleName)?.add(value.name);
        } else if (value && property.key.name !== 'providers') {
          // Configuration arguments can contain credentials. Report the call
          // target without serializing its arguments.
          const target = value.type === 'CallExpression' ? value.callee : undefined;
          const expression = target?.type === 'MemberExpression' && !target.computed &&
            target.object.type === 'Identifier' && target.property.type === 'Identifier'
            ? `${target.object.name}.${target.property.name}(...)`
            : target?.type === 'Identifier' ? `${target.name}(...)`
            : record.source.slice(value.start ?? 0, value.end ?? 0);
          diagnostics.push(createDiagnostic('MT-R003', { rawExpression: expression }, {
            file: record.display, line: value.loc?.start.line ?? 1, column: value.loc?.start.column ?? 0,
          }));
        }
      }
    }
  }});
  if (roots.size && [...roots].every(root => moduleControllers.has(root))) {
    const reachable = new Set<string>();
    const pending = [...roots];
    while (pending.length) {
      const current = pending.pop()!;
      if (reachable.has(current)) continue;
      reachable.add(current);
      for (const child of moduleImports.get(current) ?? []) if (moduleControllers.has(child)) pending.push(child);
    }
    registeredControllers.clear();
    for (const moduleName of reachable) for (const controllerName of moduleControllers.get(moduleName) ?? []) registeredControllers.add(controllerName);
  }
  for (const record of records) traverse(record.ast, { ClassDeclaration(p) {
    const controller = p.node.decorators?.find(decorator => decoratorName(decorator.expression) === 'Controller');
    if (!controller) return;
    if (hasModuleDeclaration && p.node.id && !registeredControllers.has(p.node.id.name)) {
      diagnostics.push(createDiagnostic('MT-I001', { handlerName: p.node.id.name, reason: 'controller not found in statically resolved module registrations' }, { file: record.display, line: controller.loc?.start.line ?? 1, column: controller.loc?.start.column ?? 0 }));
      return;
    }
    const guards = (decorators: Array<{ expression: Node }> | undefined) => (decorators ?? []).filter(item => decoratorName(item.expression) === 'UseGuards').flatMap(item => item.expression.type === 'CallExpression' ? item.expression.arguments : []).flatMap(item => item?.type === 'Identifier' ? [item.name] : []);
    const controllerGuards = guards(p.node.decorators ?? undefined);
    const expr = controller.expression; const raw = expr.type === 'CallExpression' ? expr.arguments[0] as Node | undefined : undefined;
    const controllerPaths = decoratorPaths(raw, p.scope);
    if (controllerPaths === undefined) diagnostics.push(createDiagnostic('MT-R003', { rawExpression: record.source.slice(raw?.start ?? 0, raw?.end ?? 0) }, { ...location(record.display, controller) }));
    const members = resolveClassMethodsWithInheritance(p.node, records);
    for (const member of members) {
      for (const decorator of member.decorators ?? []) {
        const name = decoratorName(decorator.expression); const methods = name ? http.get(name) : undefined;
        if (!methods) continue;
        const expr = decorator.expression; const routeNode = expr.type === 'CallExpression' ? expr.arguments[0] as Node | undefined : undefined;
        const routePaths = decoratorPaths(routeNode, p.scope);
        const uncertain = controllerPaths === undefined || routePaths === undefined;
        if (routeNode && routePaths === undefined) diagnostics.push(createDiagnostic('MT-R003', { rawExpression: record.source.slice(routeNode.start ?? 0, routeNode.end ?? 0) }, { ...location(record.display, decorator) }));
        const endpointGuards = [...controllerGuards, ...guards(member.decorators ?? undefined)];
        const effect = inferredEffect(member, record.ast, record.display);
        const authGuard = endpointGuards.find(guard => /jwt|auth|passport|bearer/i.test(guard));
        const auth = authGuard ? { type: /jwt|bearer|passport/i.test(authGuard) ? 'bearer' as const : 'custom' as const, evidence: { filePath: record.display, line: decorator.loc?.start.line ?? 1, signal: `guard:${authGuard}` } } : { type: 'unknown' as const };
        const params: Endpoint['params'] = [];
        let requestBody: RequestBodyDefinition | undefined;
        for (const parameter of member.params as Array<Node & { decorators?: Array<{ expression: Node }>; typeAnnotation?: Node }>) for (const parameterDecorator of parameter.decorators ?? []) {
          const parameterName = decoratorName(parameterDecorator.expression);
          const input = parameterName === 'Param' ? 'path' : parameterName === 'Query' ? 'query' : parameterName === 'Headers' ? 'header' : parameterName === 'Body' ? 'body' : undefined;
          if (!input) continue;
          const call = parameterDecorator.expression; const argument = call.type === 'CallExpression' ? call.arguments[0] as Node | undefined : undefined;
          const resolved = argument ? decoratorArgument(argument, p.scope) : undefined;

          if (input === 'body' && !resolved) {
            let dtoFound = false;
            if (parameter.typeAnnotation && (parameter.typeAnnotation as { type: string }).type === 'TSTypeAnnotation') {
              const inner = (parameter.typeAnnotation as { typeAnnotation: Node }).typeAnnotation;
              if (inner.type === 'TSTypeReference' && inner.typeName.type === 'Identifier') {
                const classDecl = findClassDeclaration(inner.typeName.name, records);
                if (classDecl) {
                  const schema = extractDtoSchema(classDecl, records);
                  if (schema) {
                    dtoFound = true;
                    requestBody = {
                      contentType: 'application/json',
                      schema: schema as unknown as Record<string, unknown>,
                      required: true,
                      provenance: { kind: 'declared', ...location(record.display, parameterDecorator.expression) },
                    };
                  }
                }
              }
            }
            if (!dtoFound) {
              params.push({ name: 'body', in: 'body', required: 'unknown', provenance: { kind: 'inferred', ...location(record.display, parameterDecorator.expression) } });
            }
          } else {
            params.push({ name: resolved ?? parameterName!.toLowerCase(), in: input, required: 'unknown', provenance: { kind: resolved === undefined ? 'inferred' : 'literal', ...location(record.display, parameterDecorator.expression) } });
          }
        }
        for (const controllerPath of controllerPaths ?? ['<dynamic-controller>']) for (const routePath of routePaths ?? ['<dynamic-route>']) for (const method of methods) {
          const endpointPath = joinPath(globalPrefix, controllerPath, routePath);
          const responses = extractResponses(member.decorators ?? undefined, method);
          endpoints.push({ id: generateEndpointId(method, endpointPath), method, path: endpointPath, auth, ...effect, params, ...(requestBody ? { requestBody } : {}), responses, middleware: endpointGuards.map(name => ({ name, provenance: { kind: 'declared' as const, ...location(record.display, decorator) } })), ...(globalPrefixLocation ? { mountChain: [globalPrefixLocation] } : {}), provenance: { kind: uncertain ? 'unresolved' : raw || routeNode ? 'literal' : 'inferred', ...location(record.display, decorator) }, confidence: uncertain ? 'uncertain' : 'confirmed', ...(uncertain ? { confidenceReason: 'MT-R003' as const } : {}) });
        }
      }
    }
  }});
  diagnostics.sort((a, b) => (a.file ?? '').localeCompare(b.file ?? '') || (a.line ?? 0) - (b.line ?? 0) || a.code.localeCompare(b.code));
  return { modelVersion: '1.2.0', project: { name, framework: 'nestjs', language: 'typescript', root: displayRoot }, endpoints: sortEndpoints(endpoints), diagnostics };
}
