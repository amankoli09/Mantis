import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';
import traverseModule, { type NodePath, type TraverseOptions } from '@babel/traverse';
import type { CallExpression, File, Node } from '@babel/types';
import { CONFIG_FILE_BYTES, createDiagnostic, generateEndpointId, readBoundedFile, sortEndpoints, validateModel, type ApiModel, type Diagnostic, type Effect, type Endpoint, type HttpMethod } from '@mantis/core';

type Traverse = (tree: Node | Node[], options: TraverseOptions) => void;
const traverse = (typeof traverseModule === 'function' ? traverseModule : (traverseModule as unknown as { default: Traverse }).default) as Traverse;
const METHOD_MAP: Record<string, HttpMethod[]> = { get: ['GET'], post: ['POST'], put: ['PUT'], patch: ['PATCH'], delete: ['DELETE'], del: ['DELETE'], head: ['HEAD'], options: ['OPTIONS'], all: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'] };

type RecordFile = { relative: string; display: string; source: string; ast: File };

async function walk(root: string, dir = ''): Promise<string[]> {
  const entries = await fs.readdir(path.join(root, dir), { withFileTypes: true });
  const result: string[] = [];
  for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory() && !['node_modules', '.git', 'dist', 'build', 'coverage', '.worktrees'].includes(entry.name)) result.push(...await walk(root, rel));
    else if (entry.isFile() && /\.(?:[cm]?js|[cm]?ts)$/.test(entry.name) && !/\.d\.[cm]?ts$/.test(entry.name)) result.push(rel);
  }
  return result;
}

function stringValue(node: Node | null | undefined): string | undefined {
  if (!node) return undefined;
  if (node.type === 'StringLiteral') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis.map(q => q.value.cooked ?? q.value.raw).join('');
  if (node.type === 'RegExpLiteral') return `/${node.pattern}/${node.flags}`;
  return undefined;
}
function pathsValue(node: Node | null | undefined): string[] | undefined {
  if (node?.type === 'ArrayExpression') {
    const values = node.elements.map(item => item && (item.type === 'StringLiteral' || item.type === 'RegExpLiteral' || item.type === 'TemplateLiteral') ? stringValue(item) : undefined);
    return values.every((value): value is string => value !== undefined) ? values : undefined;
  }
  const value = stringValue(node); return value === undefined ? undefined : [value];
}
function sourceText(record: RecordFile, node: Node): string { return record.source.slice(node.start ?? 0, node.end ?? 0).replace(/\s+/g, ' ').slice(0, 100); }
function effectFor(method: HttpMethod, handler: Node | null | undefined, display: string): { effect: Effect; effectEvidence?: Endpoint['effectEvidence'] } {
  let effect: Effect = method === 'DELETE' ? 'destructive' : ['POST', 'PUT', 'PATCH'].includes(method) ? 'write' : 'read';
  let evidence: Endpoint['effectEvidence'];
  const rank: Record<Effect, number> = { unknown: 0, read: 1, write: 2, destructive: 3 };
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    const node = value as { type?: string; callee?: Node; loc?: { start?: { line?: number } } };
    if (node.type === 'CallExpression' && node.callee) {
      const c = node.callee; const name = c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' && !c.computed && c.property.type === 'Identifier' ? c.property.name : '';
      const target: Effect | undefined = ['delete', 'deleteMany', 'destroy', 'truncate', 'unlink', 'rm', 'drop'].includes(name) ? 'destructive' : ['create', 'createMany', 'update', 'updateMany', 'save', 'insert', 'writeFile', 'appendFile'].includes(name) ? 'write' : undefined;
      if (target && rank[target] > rank[effect]) { effect = target; evidence = { filePath: display, line: node.loc?.start?.line ?? 1, signal: `call:${name}` }; }
    }
    for (const child of Object.values(value as Record<string, unknown>)) { if (Array.isArray(child)) child.forEach(visit); else visit(child); }
  };
  if (handler && (handler.type === 'ArrowFunctionExpression' || handler.type === 'FunctionExpression' || handler.type === 'FunctionDeclaration')) visit(handler.body);
  return evidence ? { effect, effectEvidence: evidence } : { effect };
}

function routeEndpoint(record: RecordFile, call: CallExpression, method: HttpMethod, routePath: string, handler: Node | null | undefined, uncertain = false): Endpoint {
  const loc = call.loc?.start;
  const inferred = effectFor(method, handler, record.display);
  return { id: generateEndpointId(method, routePath), method, path: routePath, auth: { type: 'none', details: 'no auth evidence found. A proxy or gateway may still protect it.' }, ...inferred, params: [], responses: [], middleware: [], mountChain: [], provenance: { kind: routePath.startsWith('/<') ? 'unresolved' : 'literal', filePath: record.display, line: loc?.line ?? 1, column: loc?.column ?? 0, snippet: sourceText(record, call) }, confidence: uncertain ? 'uncertain' : 'confirmed', ...(uncertain ? { confidenceReason: 'MT-R003' as const } : {}) };
}

export async function scanKoa(projectRoot: string): Promise<ApiModel> {
  const root = path.resolve(projectRoot); const displayRoot = path.relative(process.cwd(), root).split(path.sep).join('/') || '.';
  const diagnostics: Diagnostic[] = []; const records: RecordFile[] = [];
  for (const relative of await walk(root)) {
    const full = path.join(root, relative); const display = displayRoot === '.' ? relative : `${displayRoot}/${relative.split(path.sep).join('/')}`;
    try {
      const source = await readBoundedFile(full, 'source', CONFIG_FILE_BYTES);
      const ast = parse(source, { sourceType: 'unambiguous', plugins: ['typescript', 'jsx'], errorRecovery: true });
      records.push({ relative, display, source, ast });
      for (const error of ast.errors ?? []) diagnostics.push(createDiagnostic('MT-P001', { file: display, reason: error.message }, { file: display, line: error.loc?.line ?? 1, column: error.loc?.column ?? 0 }));
    } catch (error) { diagnostics.push(createDiagnostic('MT-P001', { file: display, reason: error instanceof Error ? error.message : String(error) }, { file: display, line: 1, column: 0 })); }
  }
  const endpoints: Endpoint[] = [];
  for (const record of records) {
    const routers = new Set<string>();
    traverse(record.ast, { VariableDeclarator(p) { if (p.node.id.type === 'Identifier' && p.node.init?.type === 'NewExpression' && p.node.init.callee.type === 'Identifier' && /router/i.test(p.node.init.callee.name)) routers.add(p.node.id.name); }});
    traverse(record.ast, { CallExpression(p: NodePath<CallExpression>) {
      const call = p.node; if (call.callee.type !== 'MemberExpression' || call.callee.computed || call.callee.object.type !== 'Identifier' || !routers.has(call.callee.object.name) || call.callee.property.type !== 'Identifier') return;
      const name = call.callee.property.name; const args = call.arguments;
      if (name === 'redirect' && args[0]?.type === 'StringLiteral' && args[1]?.type === 'StringLiteral') { endpoints.push(routeEndpoint(record, call, 'GET', args[0].value, null)); return; }
      if (name === 'register') {
        const paths = pathsValue(args[0] as Node); const methods = args[1]?.type === 'ArrayExpression' ? args[1].elements.map(item => item?.type === 'StringLiteral' ? item.value.toUpperCase() : undefined) : [];
        if (paths && methods.length && methods.every((m): m is HttpMethod => !!m && ['GET','POST','PUT','PATCH','DELETE','OPTIONS','HEAD'].includes(m))) for (const routePath of paths) for (const method of methods) endpoints.push(routeEndpoint(record, call, method, routePath, args[2] as Node));
        else diagnostics.push(createDiagnostic('MT-R003', { rawExpression: sourceText(record, call) }, { file: record.display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column ?? 0 }));
        return;
      }
      const methods = METHOD_MAP[name]; if (!methods || name === 'param') return;
      const named = args[0]?.type === 'StringLiteral' && args[1]?.type === 'StringLiteral' && args.length >= 3; const pathArg = (named ? args[1] : args[0]) as Node | undefined; const routePaths = pathsValue(pathArg);
      if (!routePaths) { const raw = pathArg ? sourceText(record, pathArg) : '<missing path>'; diagnostics.push(createDiagnostic('MT-R003', { rawExpression: raw }, { file: record.display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column ?? 0 })); for (const method of methods) endpoints.push(routeEndpoint(record, call, method, `/<${raw}>`, null, true)); return; }
      const dynamicRegistration = !!p.findParent(parent => parent.isLoop() || parent.isIfStatement() || parent.isConditionalExpression() || parent.isLogicalExpression() || parent.isSwitchCase());
      if (dynamicRegistration) diagnostics.push(createDiagnostic('MT-R003', { rawExpression: sourceText(record, call) }, { file: record.display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column ?? 0 }));
      const handler = args[args.length - 1] as Node | undefined; for (const routePath of routePaths) for (const method of methods) endpoints.push(routeEndpoint(record, call, method, routePath, handler, dynamicRegistration));
    }});
  }
  diagnostics.sort((a, b) => `${a.file}:${a.line}:${a.code}`.localeCompare(`${b.file}:${b.line}:${b.code}`));
  const model: ApiModel = { modelVersion: '1.2.0', project: { name: path.basename(root), framework: 'koa', language: 'javascript', root: displayRoot }, endpoints: sortEndpoints(endpoints), diagnostics };
  const checked = validateModel(model); if (!checked.success) throw new Error(checked.errors.map((e: { path: string; message: string }) => `${e.path}: ${e.message}`).join('\n'));
  return model;
}
