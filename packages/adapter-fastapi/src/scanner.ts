import { promises as fs } from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE_BYTES, createDiagnostic, generateEndpointId, readBoundedFile, sortEndpoints, type ApiModel, type AuthDefinition, type Diagnostic, type Effect, type Endpoint, type HttpMethod } from '@mantis/core';

const methods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']);
type RecordFile = { file: string; display: string; source: string; lines: string[] };
type Router = { name: string; file: RecordFile; prefix: string; dependencies: string[]; routes: Route[] };
type Route = { receiver: string; methods: string[]; localPath: string; dynamic: boolean; line: number; functionName?: string; status?: number; responseModel?: string; dependencies: string[]; raw: string };
type Mount = { receiver: string; target: string; prefix: string; dynamic: boolean; line: number; file: RecordFile; dependencies: string[] };
type ScanOptions = { detectOnly?: boolean };

async function filesIn(root: string, dir = ''): Promise<string[]> {
  let entries: import('node:fs').Dirent[];
  try { entries = await fs.readdir(path.join(root, dir), { withFileTypes: true }); } catch { return []; }
  const output: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory() && !['node_modules', '.git', 'dist', 'build', 'coverage', '.venv', 'venv', '__pycache__', '.worktrees'].includes(entry.name)) output.push(...await filesIn(root, relative));
    else if (entry.isFile() && entry.name.endsWith('.py')) output.push(relative);
  }
  return output;
}
function lineOf(source: string, index: number): number { return source.slice(0, index).split('\n').length; }
function literal(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const match = value.trim().match(/^(["'])(.*?)\1$/);
  return match?.[2];
}
function kw(text: string, name: string): string | undefined {
  const match = text.match(new RegExp(`(?:^|[,\\s])${name}\\s*=\\s*([^,\\)]+)`));
  return match?.[1]?.trim();
}
function joinPath(...parts: string[]): string {
  const value = parts.filter(Boolean).join('').replace(/\/+/g, '/');
  return value ? (value.startsWith('/') ? value : `/${value}`) : '/';
}
function namesFromDepends(text: string): string[] {
  return [...text.matchAll(/Depends\(\s*([A-Za-z_]\w*)/g)].map(match => match[1]!);
}
function authFor(names: string[], file: string, line: number): AuthDefinition {
  const name = names.find(item => /oauth|jwt|bearer|token|auth|security|apikey|api_key|require|protect/i.test(item));
  if (!name) return { type: 'unknown' };
  const lowered = name.toLowerCase();
  const type = /bearer|oauth|jwt|token/.test(lowered) ? 'bearer' : /api.?key/.test(lowered) ? 'apiKey' : 'custom';
  return { type, evidence: { filePath: file, line, signal: `Depends:${name}` } };
}
function effectFor(body: string, file: string, start: number): { effect: Effect; effectEvidence?: Endpoint['effectEvidence'] } {
  const checks: Array<[RegExp, Extract<Effect, 'write' | 'destructive'>, string]> = [
    [/\.(?:delete|remove|unlink|destroy)\s*\(/i, 'destructive', 'database:delete'],
    [/\b(?:os\.remove|shutil\.rmtree)\s*\(/i, 'destructive', 'filesystem:remove'],
    [/\.(?:create|insert|update|save|commit|add)\s*\(/i, 'write', 'database:write'],
    [/\b(?:requests|httpx)\.(?:post|put|patch)\s*\(/i, 'write', 'http:write'],
    [/\.(?:send|publish|enqueue)\s*\(/i, 'write', 'side-effect:send'],
  ];
  for (const [pattern, effect, signal] of checks) { const match = pattern.exec(body); if (match?.index !== undefined) return { effect, effectEvidence: { filePath: file, line: start + lineOf(body, match.index) - 1, signal } }; }
  return { effect: 'unknown' };
}
function blockAfter(record: RecordFile, line: number): string {
  const base = record.lines[line - 1]?.match(/^\s*/)?.[0].length ?? 0;
  const result: string[] = [];
  for (let index = line; index < record.lines.length; index++) {
    const value = record.lines[index]!;
    if (result.length && value.trim() && (value.match(/^\s*/)?.[0].length ?? 0) <= base && !value.trimStart().startsWith('@')) break;
    result.push(value);
  }
  return result.join('\n');
}
function paramsFor(signature: string, routePath: string, record: RecordFile, line: number): Endpoint['params'] {
  const params: Endpoint['params'] = [];
  for (const raw of signature.split(',').map(item => item.trim()).filter(Boolean)) {
    const name = raw.match(/^([A-Za-z_]\w*)/)?.[1]; if (!name || ['self', 'request', 'response', 'background_tasks'].includes(name)) continue;
    const annotation = raw.match(/:\s*([^=,]+)/)?.[1]?.trim();
    const required = !/=/.test(raw);
    let location: 'path' | 'query' | 'header' | 'body' = routePath.includes(`{${name}}`) ? 'path' : 'query';
    if (/\bHeader\s*\(/.test(raw)) location = 'header'; else if (/\b(?:Body|Form|File|UploadFile)\b/.test(raw)) location = 'body';
    const type = annotation?.replace(/\s*=.*$/, '').trim();
    params.push({ name, in: location, required: location === 'path' ? true : required, ...(type ? { type } : {}), provenance: { kind: 'inferred', filePath: record.display, line, column: 0 } });
  }
  return params;
}

export async function scanFastApi(root: string, options: ScanOptions = {}): Promise<ApiModel | boolean> {
  const absolute = path.resolve(root);
  const discovered = await filesIn(absolute);
  const records: RecordFile[] = [];
  for (const file of discovered) {
    try { const source = await readBoundedFile(path.join(absolute, file), 'source', CONFIG_FILE_BYTES); records.push({ file: file.split(path.sep).join('/'), display: path.join(path.relative(process.cwd(), absolute), file).split(path.sep).join('/') || file, source, lines: source.split('\n') }); } catch { /* reported below only for full scan */ }
  }
  if (options.detectOnly) return records.some(record => /(?:from\s+fastapi\s+import|import\s+fastapi\b)/.test(record.source));
  let name = path.basename(absolute);
  try { name = (JSON.parse(await readBoundedFile(path.join(absolute, 'package.json'), 'manifest', CONFIG_FILE_BYTES)) as { name?: string }).name || name; } catch { /* pyproject-only projects */ }
  const displayRoot = path.relative(process.cwd(), absolute).split(path.sep).join('/') || '.';
  const diagnostics: Diagnostic[] = [];
  const routers = new Map<string, Router>(); const mounts: Mount[] = []; const imports = new Map<string, Map<string, string>>();
  for (const record of records) {
    const aliases = new Map<string, string>();
    for (const item of record.source.matchAll(/^\s*from\s+([\w.]+)\s+import\s+(.+)$/gm)) for (const token of item[2]!.split(',')) { const [original, local] = token.trim().split(/\s+as\s+/); if (original) aliases.set(local ?? original, item[1]!); }
    imports.set(record.file, aliases);
    for (const item of record.source.matchAll(/^(\s*)(\w+)\s*=\s*(?:FastAPI|APIRouter)\s*\(([^\n]*)\)/gm)) {
      const receiver = item[2]!; const args = item[3]!; const prefix = literal(kw(args, 'prefix')) ?? (receiver === 'app' ? literal(kw(args, 'root_path')) ?? '' : '');
      routers.set(`${record.file}:${receiver}`, { name: receiver, file: record, prefix, dependencies: namesFromDepends(args), routes: [] });
    }
    const decorators = [...record.source.matchAll(/^\s*@([A-Za-z_]\w*)\.(get|post|put|patch|delete|options|head|api_route)\s*\(([^\n]*)\)\s*\n\s*(?:async\s+)?def\s+(\w+)\s*\(([^)]*)\)/gim)];
    for (const item of decorators) {
      const receiver = item[1]!; const kind = item[2]!.toUpperCase(); const args = item[3]!; const route = literal(args.match(/^\s*([^,\)]+)/)?.[1]); const rawMethods = args.match(/methods\s*=\s*\[([^\]]*)\]/)?.[1]; const routeMethods = kind === 'API_ROUTE' ? [...(rawMethods?.matchAll(/["']([A-Za-z]+)["']/g) ?? [])].map(x => x[1]!.toUpperCase()) : [kind];
      const start = item.index ?? 0; const line = lineOf(record.source, start); const router = routers.get(`${record.file}:${receiver}`);
      if (!router) continue;
      router.routes.push({ receiver, methods: routeMethods.length ? routeMethods : ['GET'], localPath: route ?? `/<${args.slice(0, 60)}>`, dynamic: !route, line, functionName: item[4], status: Number(kw(args, 'status_code')) || undefined, responseModel: kw(args, 'response_model')?.replace(/[^A-Za-z0-9_.]/g, ''), dependencies: [...router.dependencies, ...namesFromDepends(args), ...namesFromDepends(item[5]!)], raw: args });
    }
    for (const item of record.source.matchAll(/^(\s*)(\w+)\.include_router\s*\(\s*([\w.]+)([^\n]*)\)/gm)) {
      const receiver = item[2]!; const target = item[3]!.split('.').pop()!; const tail = item[4]!; const prefix = literal(kw(tail, 'prefix')); mounts.push({ receiver, target, prefix: prefix ?? '', dynamic: /prefix\s*=/.test(tail) && !prefix, line: lineOf(record.source, item.index ?? 0), file: record, dependencies: namesFromDepends(tail) });
    }
  }
  const endpoints: Endpoint[] = [];
  const build = (router: Router, prefix: string, chain: Array<{ filePath: string; line: number }>, inherited: string[], uncertain = false, seen = new Set<string>()): void => {
    if (seen.has(`${router.file.file}:${router.name}`)) return; const nextSeen = new Set(seen).add(`${router.file.file}:${router.name}`);
    for (const route of router.routes) {
      const routePath = joinPath(prefix, router.prefix, route.localPath); const body = blockAfter(router.file, route.line); const signature = router.file.lines[route.line]?.match(/def\s+\w+\s*\(([^)]*)\)/)?.[1] ?? '';
      for (const rawMethod of route.methods) { if (!methods.has(rawMethod)) continue; const inferred = effectFor(body, router.file.display, route.line + 1); const dynamic = uncertain || route.dynamic; const dependencies = [...inherited, ...route.dependencies];
        const bodyParam = signature.split(',').some(value => /(?:\bBody\s*\(|:\s*[A-Z]\w*)/.test(value));
        const responses = route.status ? [{ statusCode: route.status, ...(route.responseModel ? { schema: { $ref: route.responseModel } } : {}) }] : route.responseModel ? [{ statusCode: 200, schema: { $ref: route.responseModel } }] : [];
        const endpoint: Endpoint = { id: generateEndpointId(rawMethod, routePath), method: rawMethod as HttpMethod, path: routePath, ...(route.functionName ? { description: `Handler: ${router.file.display}:${route.line + 1}:0 (${route.functionName})` } : {}), auth: authFor(dependencies, router.file.display, route.line), effect: inferred.effect, ...(inferred.effectEvidence ? { effectEvidence: inferred.effectEvidence } : {}), params: paramsFor(signature, routePath, router.file, route.line + 1), ...(bodyParam ? { requestBody: { contentType: 'application/json', required: true, provenance: { kind: 'inferred', filePath: router.file.display, line: route.line + 1, column: 0 } } } : {}), responses, middleware: dependencies.map(dep => ({ name: dep, provenance: { kind: 'inferred', filePath: router.file.display, line: route.line, column: 0 } })), ...(chain.length ? { mountChain: chain } : {}), provenance: { kind: route.dynamic ? 'unresolved' : 'literal', filePath: router.file.display, line: route.line, column: 0 }, confidence: dynamic ? 'uncertain' : 'confirmed', confidenceReason: dynamic ? 'MT-R003' : null };
        endpoints.push(endpoint); if (route.dynamic) diagnostics.push(createDiagnostic('MT-R003', { rawExpression: route.raw.slice(0, 60) }, { file: router.file.display, line: route.line, column: 0 }));
      }
    }
    for (const mount of mounts.filter(item => item.file === router.file && item.receiver === router.name)) {
      let child = routers.get(`${router.file.file}:${mount.target}`);
      if (!child) {
        const importedModule = imports.get(router.file.file)?.get(mount.target); const candidate = importedModule?.replace(/\./g, '/') + '.py';
        if (candidate) child = routers.get(`${candidate}:${mount.target}`) ?? [...routers.values()].find(value => value.name === mount.target && value.file.file.endsWith(candidate));
      }
      if (!child) { diagnostics.push(createDiagnostic('MT-R002', { mountPath: mount.prefix || '/', routerIdentifier: mount.target }, { file: mount.file.display, line: mount.line, column: 0 })); continue; }
      if (mount.dynamic) diagnostics.push(createDiagnostic('MT-R003', { rawExpression: 'include_router prefix' }, { file: mount.file.display, line: mount.line, column: 0 }));
      build(child, joinPath(prefix, router.prefix, mount.prefix), [...chain, { filePath: mount.file.display, line: mount.line }], [...inherited, ...router.dependencies, ...mount.dependencies], uncertain || mount.dynamic, nextSeen);
    }
  };
  const roots = [...routers.values()].filter(router => /(?:^|:)app$/.test(`${router.file.file}:${router.name}`));
  for (const router of roots) build(router, '', [], []);
  if (!roots.length && routers.size) diagnostics.push(createDiagnostic('MT-R005', { feature: 'FastAPI application instance not found; standalone routers are not emitted' }, { file: displayRoot }));
  const unique = new Map<string, Endpoint>(); for (const endpoint of endpoints) if (!unique.has(endpoint.id)) unique.set(endpoint.id, endpoint); else diagnostics.push(createDiagnostic('MT-R005', { feature: `duplicate route ${endpoint.id}` }, { file: endpoint.provenance.filePath, line: endpoint.provenance.line, column: 0 }));
  diagnostics.sort((a, b) => (a.file ?? '').localeCompare(b.file ?? '') || (a.line ?? 0) - (b.line ?? 0) || a.code.localeCompare(b.code));
  return { modelVersion: '1.2.0', project: { name, framework: 'fastapi', language: 'python', root: displayRoot }, endpoints: sortEndpoints([...unique.values()]), diagnostics };
}
