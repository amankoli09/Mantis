import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createDiagnostic, generateEndpointId, sortEndpoints, type ApiModel, type Diagnostic, type Effect, type Endpoint, type HttpMethod } from '@mantis/core';
import { parseSource } from '@mantis/parser-wasm';

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'];
const SKIP = new Set(['.git', '.venv', 'venv', '__pycache__', 'node_modules', 'dist', 'build']);
const NO_AUTH = 'no auth evidence found; A proxy or gateway may still protect it.';
type RecordFile = { file: string; source: string; lines: string[] };
type Handler = { methods: HttpMethod[]; body: string; line: number; decorators: string; name: string };

async function pythonFiles(root: string, relative = ''): Promise<string[]> {
  let entries: import('node:fs').Dirent[];
  try { entries = await fs.readdir(path.join(root, relative), { withFileTypes: true }); } catch { return []; }
  const out: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const child = path.join(relative, entry.name);
    if (entry.isDirectory() && !SKIP.has(entry.name)) out.push(...await pythonFiles(root, child));
    else if (entry.isFile() && entry.name.endsWith('.py')) out.push(child.split(path.sep).join('/'));
  }
  return out;
}

function lineOf(source: string, at: number): number { return source.slice(0, at).split('\n').length; }
function indentedBlock(lines: string[], line: number): string {
  const base = lines[line - 1]?.match(/^\s*/)?.[0].length ?? 0; const out: string[] = [];
  for (let i = line; i < lines.length; i++) { const text = lines[i]!; const indent = text.match(/^\s*/)?.[0].length ?? 0; if (text.trim() && indent <= base) break; out.push(text); }
  return out.join('\n');
}
function methodFromDecorators(decorators: string): HttpMethod[] | undefined {
  const found = [...decorators.matchAll(/@require_http_methods\s*\(\s*\[([^\]]+)]\s*\)/g)].flatMap(m => [...m[1]!.matchAll(/['\"]([A-Z]+)['\"]/g)].map(x => x[1]!));
  if (/@require_GET\b/.test(decorators)) found.push('GET'); if (/@require_POST\b/.test(decorators)) found.push('POST'); if (/@require_safe\b/.test(decorators)) found.push('GET', 'HEAD');
  return found.length ? found.filter((m): m is HttpMethod => METHODS.includes(m as HttpMethod)) : undefined;
}
function handlersFor(record: RecordFile): Map<string, Handler> {
  const out = new Map<string, Handler>(); const source = record.source;
  const fn = /((?:^[ \t]*@[^\n]+\n)*)^[ \t]*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\([^\n]*\)\s*:/gm;
  for (const hit of source.matchAll(fn)) { const line = lineOf(source, hit.index! + hit[0]!.lastIndexOf('def ')); const decorators = hit[1] ?? ''; out.set(hit[2]!, { name: hit[2]!, methods: methodFromDecorators(decorators) ?? METHODS, body: indentedBlock(record.lines, line), line, decorators }); }
  const cls = /^[ \t]*class\s+([A-Za-z_]\w*)\s*(?:\([^)]*\))?[ \t]*:/gm;
  for (const hit of source.matchAll(cls)) {
    const classLine = lineOf(source, hit.index!); const block = indentedBlock(record.lines, classLine);
    const classMethods: HttpMethod[] = []; let body = '';
    for (const method of block.matchAll(/^\s+(?:async\s+)?def\s+(get|post|put|patch|delete|options|head)\s*\([^\n]*\)\s*:/gm)) { classMethods.push(method[1]!.toUpperCase() as HttpMethod); body += '\n' + indentedBlock(block.split('\n'), lineOf(block, method.index!)); }
    if (classMethods.length) out.set(hit[1]!, { name: hit[1]!, methods: [...new Set(classMethods)], body, line: classLine, decorators: '' });
  }
  return out;
}
function routePath(raw: string, regex: boolean): { path: string; params: string[] } {
  const params: string[] = []; let value = raw;
  if (regex) value = value.replace(/^\^|\$$/g, '').replace(/\(\?P<([A-Za-z_]\w*)>[^)]+\)/g, (_, n) => { params.push(n); return `:${n}`; });
  else value = value.replace(/<(?:(?:int|str|slug|uuid|path):)?([A-Za-z_]\w*)>/g, (_, n) => { params.push(n); return `:${n}`; });
  return { path: '/' + value.replace(/^\/+|\/+$/g, ''), params };
}
function joinPath(prefix: string, child: string): string { const x = `${prefix}/${child}`.replace(/\/+/g, '/').replace(/\/$/, ''); return x || '/'; }
function effectFor(body: string, file: string, start: number): { effect: Effect; effectEvidence?: Endpoint['effectEvidence'] } {
  const checks: Array<[RegExp, Effect, string]> = [[/\.(?:delete|remove|unlink|destroy)\s*\(/i, 'destructive', 'database:delete'], [/\b(?:os\.remove|shutil\.rmtree)\s*\(/, 'destructive', 'filesystem:remove'], [/\.(?:create|update|save|bulk_create|commit|add)\s*\(/i, 'write', 'database:write'], [/\b(?:requests|httpx)\.(?:post|put|patch)\s*\(/i, 'write', 'http:write'], [/\.(?:send|publish|enqueue|set)\s*\(/i, 'write', 'side-effect:write'], [/\.(?:get|filter|all|exists|first)\s*\(/i, 'read', 'database:read']];
  for (const [pattern, effect, signal] of checks) { const found = pattern.exec(body); if (found?.index !== undefined) return { effect, effectEvidence: { filePath: file, line: start + lineOf(body, found.index) - 1, signal } }; }
  return { effect: 'unknown' };
}
function paramsFor(routeParams: string[], body: string, file: string, line: number): Endpoint['params'] {
  const params: Endpoint['params'] = routeParams.map(name => ({ name, in: 'path', required: true, provenance: { kind: 'inferred', filePath: file, line, column: 0 } }));
  const patterns: Array<[RegExp, 'query' | 'body' | 'header']> = [[/request\.(?:GET|query_params)\s*\[\s*['\"]([^'\"]+)/g, 'query'], [/request\.(?:POST|data)\s*\[\s*['\"]([^'\"]+)/g, 'body'], [/request\.headers\s*\[\s*['\"]([^'\"]+)/g, 'header']];
  for (const [pattern, place] of patterns) for (const hit of body.matchAll(pattern)) if (!params.some(p => p.name === hit[1] && p.in === place)) params.push({ name: hit[1]!, in: place, required: 'unknown', provenance: { kind: 'inferred', filePath: file, line, column: 0 } });
  return params;
}
function authFor(handler: Handler, file: string): Endpoint['auth'] {
  const marker = /(?:login_required|permission_required|IsAuthenticated|authentication_classes|permission_classes|LoginRequiredMixin)/.exec(handler.decorators + '\n' + handler.body);
  if (!marker) return { type: 'unknown', details: NO_AUTH };
  return { type: /(?:JWT|Token|Bearer)/i.test(marker[0]) ? 'bearer' : 'custom', details: `authentication evidence: ${marker[0]}`, evidence: { filePath: file, line: handler.line, signal: marker[0] } };
}
function localModule(record: RecordFile, value: string): string | undefined {
  const text = value.replace(/^['\"]|['\"]$/g, ''); if (!text) return undefined;
  const base = record.file.split('/').slice(0, -1); let dots = 0; while (text[dots] === '.') dots++;
  const tail = text.slice(dots).split('.').filter(Boolean); const dirs = dots ? base.slice(0, Math.max(0, base.length - dots + 1)) : [];
  return [...dirs, ...tail].join('/') + '.py';
}

export async function scanDjango(root: string): Promise<ApiModel> {
  const absolute = path.resolve(root), diagnostics: Diagnostic[] = [], records = new Map<string, RecordFile>();
  for (const file of await pythonFiles(absolute)) { const source = await fs.readFile(path.join(absolute, file), 'utf8'); const parsed = await parseSource('python', file, source); records.set(file, { file, source, lines: source.split('\n') }); for (const error of parsed.errors) diagnostics.push(createDiagnostic('MT-P001', { file, reason: error.reason }, { file, line: error.line, column: error.column })); }
  const handlers = new Map<string, Handler>(); for (const record of records.values()) for (const [name, handler] of handlersFor(record)) { handlers.set(`${record.file}:${name}`, handler); if (!handlers.has(name)) handlers.set(name, handler); }
  const endpoints: Endpoint[] = []; const visit = (file: string, prefix = '', chain: Array<{ filePath: string; line: number }> = [], seen = new Set<string>()) => {
    if (seen.has(`${file}:${prefix}`)) return; seen.add(`${file}:${prefix}`); const record = records.get(file); if (!record) return;
    const route = /\b(path|re_path)\s*\(\s*(?:r)?['\"]([^'\"]+)['\"]\s*,\s*([^\n\)]*(?:\)[^\n]*)?)/g;
    for (const hit of record.source.matchAll(route)) {
      const line = lineOf(record.source, hit.index!), rawHandler = hit[3]!.trim(), parsed = routePath(hit[2]!, hit[1] === 're_path'), fullPath = joinPath(prefix, parsed.path);
      const include = /include\s*\(\s*(?:\(\s*)?['\"]([^'\"]+)/.exec(rawHandler);
      if (include) { const target = localModule(record, include[1]!); if (target && records.has(target)) visit(target, fullPath, [...chain, { filePath: record.file, line }], seen); else diagnostics.push(createDiagnostic('MT-R001', { importPath: include[1]!, sourceFile: record.file }, { line, column: 0 })); continue; }
      const name = /([A-Za-z_]\w*)\s*(?:\.as_view\s*\(\s*\))?/.exec(rawHandler)?.[1]; const handler = name ? handlers.get(`${file.replace(/urls\.py$/, 'views.py')}:${name}`) ?? handlers.get(name) : undefined;
      if (!handler) { diagnostics.push(createDiagnostic('MT-I001', { handlerName: name, reason: 'Django view was not found' }, { file: record.file, line, column: 0 })); continue; }
      for (const method of handler.methods) { const viewFile = file.replace(/urls\.py$/, 'views.py'); const effect = effectFor(handler.body, viewFile, handler.line); endpoints.push({ id: generateEndpointId(method, fullPath), method, path: fullPath, auth: authFor(handler, viewFile), ...effect, params: paramsFor(parsed.params, handler.body, viewFile, handler.line), responses: [], middleware: [], provenance: { kind: 'literal', filePath: record.file, line, column: 0 }, ...(chain.length ? { mountChain: chain } : {}), confidence: handler.methods.length === METHODS.length ? 'uncertain' : 'confirmed', ...(handler.methods.length === METHODS.length ? { confidenceReason: 'MT-R003' as const } : {}) }); }
    }
  };
  const urlFiles = [...records.keys()].filter(f => /(?:^|\/)urls\.py$/.test(f)); const rootFiles = urlFiles.filter(f => !f.includes('/'));
  for (const rootFile of (rootFiles.length ? rootFiles : urlFiles)) visit(rootFile);
  return { modelVersion: '1.2.0', project: { framework: 'django', language: 'python', root }, endpoints: sortEndpoints(endpoints), diagnostics };
}
