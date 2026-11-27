import { promises as fs } from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE_BYTES, createDiagnostic, generateEndpointId, readBoundedFile, sortEndpoints, type ApiModel, type Diagnostic, type Endpoint, type HttpMethod } from '@mantis/core';
import { parseSource } from '@mantis/parser-wasm';

const METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']);
type File = { relative: string; display: string; source: string; lines: string[] };
type Blueprint = { prefix: string; file: File; receiver: string };
type Route = { receiver: string; path: string; methods: HttpMethod[]; line: number; handler?: string; dynamic: boolean; file: File };

async function walk(root: string, relative = ''): Promise<string[]> {
  const entries = await fs.readdir(path.join(root, relative), { withFileTypes: true }).catch(() => [] as import('node:fs').Dirent[]);
  const files: string[] = [];
  for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const child = path.join(relative, entry.name);
    if (entry.isDirectory() && !['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build'].includes(entry.name)) files.push(...await walk(root, child));
    else if (entry.isFile() && entry.name.endsWith('.py')) files.push(child);
  }
  return files;
}
const string = (value: string | undefined): string | undefined => value?.trim().match(/^(?:[rRbBfF]{0,2})?(['"])([\s\S]*)\1$/)?.[2];
const lineAt = (source: string, index: number) => source.slice(0, index).split('\n').length;
function pathJoin(...parts: string[]) { const p = parts.filter(Boolean).join('/').replace(/\/+/g, '/'); return p ? (p.startsWith('/') ? p : `/${p}`) : '/'; }
function methods(value?: string): HttpMethod[] {
  if (!value) return ['GET'];
  const out = [...value.matchAll(/['"]([A-Za-z]+)['"]/g)].map((match) => match[1]!.toUpperCase()).filter((method): method is HttpMethod => METHODS.has(method as HttpMethod));
  return out.length ? [...new Set(out)] : ['GET'];
}
function converters(route: string, file: File, line: number): Endpoint['params'] {
  return [...route.matchAll(/<(?:(\w+)(?:\([^>]*\))?:)?(\w+)>/g)].map((match) => ({ name: match[2]!, in: 'path' as const, required: true, type: ({ int: 'integer', float: 'number', uuid: 'string', path: 'string', string: 'string' } as Record<string, string>)[match[1] ?? 'string'] ?? 'unknown', provenance: { kind: 'inferred' as const, filePath: file.display, line, column: 1 } }));
}
function bodyFor(file: File, name?: string): string {
  if (!name) return ''; const match = new RegExp(`^\\s*def\\s+${name}\\s*\\([^\\n]*\\):`, 'm').exec(file.source); if (!match || match.index === undefined) return '';
  const rest = file.source.slice(match.index + match[0].length); const next = /^\s*(?:@|def |class )/m.exec(rest); return match[0] + rest.slice(0, next?.index);
}
function inputs(body: string, file: File, line: number, route: string): Endpoint['params'] {
  const found = converters(route, file, line);
  const patterns: Array<[RegExp, 'query' | 'header' | 'body', string]> = [
    [/request\.args(?:\.get(?:list)?\(\s*|\[\s*)['"]([^'"]+)/g, 'query', 'string'], [/request\.headers(?:\.get\(\s*|\[\s*)['"]([^'"]+)/g, 'header', 'string'], [/request\.(?:form|files)\s*\[\s*['"]([^'"]+)/g, 'body', 'string'], [/request\.(?:json|get_json\([^)]*\))\s*\[\s*['"]([^'"]+)/g, 'body', 'unknown']
  ];
  for (const [pattern, where, type] of patterns) for (const match of body.matchAll(pattern)) found.push({ name: match[1]!, in: where, required: 'unknown', type, provenance: { kind: 'inferred', filePath: file.display, line, column: 1 } });
  return found;
}
function auth(body: string, decorators: string[], file: File, line: number): Endpoint['auth'] {
  const below = decorators.filter((d) => /(?:login_required|jwt_required|auth\.login_required|roles_required|auth_required|token_required|require_auth)/.test(d));
  const optional = below.some((d) => /jwt_required\([^)]*optional\s*=\s*True/.test(d));
  if (below.length && !optional) return { type: below.some((d) => /jwt|token|auth/.test(d)) ? 'bearer' : 'cookie', details: below.join(', '), evidence: { filePath: file.display, line, signal: 'route decorator' } };
  if (/request\.headers(?:\.get|\[)[\s\S]{0,80}Authorization[\s\S]{0,160}(?:abort\(401|,\s*401)/.test(body)) return { type: 'bearer', details: 'custom decorator evidence', evidence: { filePath: file.display, line, signal: 'Authorization + 401' } };
  return { type: 'none', details: 'no auth evidence found. A proxy or gateway may still protect it.' };
}
export async function scanFlask(root: string): Promise<ApiModel> {
  const absolute = path.resolve(root); const diagnostics: Diagnostic[] = []; const records: File[] = [];
  for (const relative of await walk(absolute)) try {
    const source = await readBoundedFile(path.join(absolute, relative), 'source', CONFIG_FILE_BYTES); const display = path.join(path.relative(process.cwd(), absolute), relative).split(path.sep).join('/') || relative;
    const parsed = await parseSource('python', display, source); for (const error of parsed.errors) diagnostics.push(createDiagnostic('MT-P001', { file: display, reason: error.reason }, { file: display, line: error.line, column: error.column }));
    records.push({ relative: relative.split(path.sep).join('/'), display, source, lines: source.split('\n') });
  } catch { diagnostics.push(createDiagnostic('MT-P001', { file: relative, reason: 'unable to read source' })); }
  const blueprints = new Map<string, Blueprint>(); const routes: Route[] = [];
  for (const file of records) {
    for (const match of file.source.matchAll(/^(\w+)\s*=\s*Blueprint\s*\(([^\n]*)\)/gm)) blueprints.set(match[1]!, { receiver: match[1]!, prefix: string(match[2].match(/url_prefix\s*=\s*([^,)]+)/)?.[1]) ?? '', file });
    for (const match of file.source.matchAll(/^\s*@([\w.]+)\.(route|get|post|put|delete|patch)\s*\(([^\n]*)\)\s*\n((?:\s*@[^\n]*\n)*)\s*def\s+(\w+)/gm)) {
      const receiver = match[1]!; const verb = match[2]!; const args = match[3]!; const routePath = string(args.match(/^\s*((?:[rRbBfF]{0,2})?(?:'[^']*'|"[^"]*"))/)?.[1]); const line = lineAt(file.source, match.index!);
      if (!routePath) { diagnostics.push(createDiagnostic('MT-R003', { rawExpression: args }, { file: file.display, line })); continue; }
      const allDecorators = `${match[0].slice(0, match[0].lastIndexOf('def '))}`.match(/^\s*@[^\n]*/gm) ?? [];
      routes.push({ receiver, path: routePath, methods: verb === 'route' ? methods(args.match(/methods\s*=\s*(\[[^\]]*\])/s)?.[1]) : [verb.toUpperCase() as HttpMethod], line, handler: match[5], dynamic: false, file });
      for (const nested of allDecorators.slice(1)) { const nestedMatch = /@([\w.]+)\.(route|get|post|put|delete|patch)\s*\(([^\n]*)\)/.exec(nested); const nestedPath = string(nestedMatch?.[3]?.match(/^\s*((?:[rRbBfF]{0,2})?(?:'[^']*'|"[^"]*"))/)?.[1]); if (nestedMatch && nestedPath) routes.push({ receiver: nestedMatch[1]!, path: nestedPath, methods: nestedMatch[2] === 'route' ? methods(nestedMatch[3].match(/methods\s*=\s*(\[[^\]]*\])/s)?.[1]) : [nestedMatch[2]!.toUpperCase() as HttpMethod], line: line + 1, handler: match[5], dynamic: false, file }); }
      // Persist decorators on the source-local pseudo route metadata via handler lookup below.
      void allDecorators;
    }
    for (const match of file.source.matchAll(/^(\w+)\.add_url_rule\s*\(\s*([^,\n]+)([^\n]*)\)/gm)) { const routePath = string(match[2]); if (routePath) routes.push({ receiver: match[1]!, path: routePath, methods: methods(match[3].match(/methods\s*=\s*(\[[^\]]*\])/s)?.[1]), line: lineAt(file.source, match.index!), handler: match[3].match(/view_func\s*=\s*(\w+)/)?.[1], dynamic: false, file }); }
    for (const match of file.source.matchAll(/(\w+)\.add_resource\s*\(\s*(\w+)\s*,\s*([^,\n)]+)/g)) { const routePath = string(match[3]); if (routePath) routes.push({ receiver: match[1]!, path: routePath, methods: ['GET'], line: lineAt(file.source, match.index!), handler: match[2], dynamic: false, file }); }
  }
  const prefixes = new Map<string, string>(); for (const [name, bp] of blueprints) prefixes.set(name, bp.prefix);
  for (const file of records) for (const match of file.source.matchAll(/(\w+)\.register_blueprint\s*\(\s*(\w+)([^\n]*)\)/g)) { const parent = match[1]!, child = match[2]!, override = string(match[3].match(/url_prefix\s*=\s*([^,)]+)/)?.[1]); prefixes.set(child, pathJoin(prefixes.get(parent) ?? '', override ?? prefixes.get(child) ?? '')); }
  const endpoints: Endpoint[] = [];
  for (const route of routes) {
    const routePath = pathJoin(prefixes.get(route.receiver) ?? '', route.path); let body = bodyFor(route.file, route.handler); const decoratorLines = route.file.source.match(new RegExp(`@[^\\n]+\\n(?:@[^\\n]+\\n)*\\s*def\\s+${route.handler}\\b`, 'g')) ?? [];
    const classMatch = route.handler ? new RegExp(`class\\s+${route.handler}\\b([\\s\\S]*)`, 'm').exec(route.file.source) : undefined;
    const classBody = classMatch?.[0] ?? ''; if (classMatch) body = classBody;
    const classMethods = [...classBody.matchAll(/^\s+def\s+(get|post|put|patch|delete|head|options)\s*\(/gmi)].map((match) => match[1]!.toUpperCase() as HttpMethod);
    const effectiveMethods = classMethods.length ? classMethods : route.methods;
    const hook = route.file.source.match(new RegExp(`@${route.receiver}\\.(?:before_request|before_app_request)\\s*\\n\\s*def[\\s\\S]*?(?:abort\\((401|403)\\)|,\\s*(401|403))`, 'm'));
    const routeAuth = hook ? { type: 'custom' as const, details: `${route.receiver} before_request auth evidence`, evidence: { filePath: route.file.display, line: lineAt(route.file.source, hook.index ?? 0), signal: 'hook returns 401/403' } } : auth(body, decoratorLines, route.file, route.line);
    for (const method of effectiveMethods) endpoints.push({ id: generateEndpointId(method, routePath), method, path: routePath, auth: routeAuth, effect: /\.(?:delete|remove|unlink|destroy)\s*\(/.test(body) ? 'destructive' : /\.(?:create|insert|update|save|commit|add)\s*\(/.test(body) ? 'write' : 'read', params: inputs(body, route.file, route.line, routePath), responses: [], middleware: [], provenance: { kind: 'literal', filePath: route.file.display, line: route.line, column: 1 }, confidence: 'confirmed' });
  }
  return { modelVersion: '1.2.0', project: { name: path.basename(absolute), framework: 'flask', language: 'python', root: absolute }, endpoints: sortEndpoints(endpoints), diagnostics: diagnostics.sort((a, b) => `${a.file}:${a.line}` < `${b.file}:${b.line}` ? -1 : 1) };
}
