import { promises as fs } from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE_BYTES, createDiagnostic, generateEndpointId, readBoundedFile, sortEndpoints, type ApiModel, type Diagnostic, type Effect, type Endpoint, type HttpMethod } from '@mantis/core';
import { parseSource } from '@mantis/parser-wasm';

const METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']);
const ignored = new Set(['.git', 'node_modules', 'target', 'build', 'dist', '.worktrees']);
const lineOf = (source: string, offset: number) => source.slice(0, offset).split('\n').length;
const clean = (value: string) => value.trim().replace(/^['"]|['"]$/g, '');
const display = (root: string, file: string) => path.join(path.relative(process.cwd(), root), file).split(path.sep).join('/') || file;
function join(...parts: string[]): string { const v = parts.join('/').replace(/\/+/g, '/').replace(/\/\/+/, '/'); return v === '/' ? v : `/${v.replace(/^\/+|\/+$/g, '')}`.replace(/\/$/, '') || '/'; }
function strings(raw: string | undefined): string[] {
  if (!raw) return [''];
  const found = [...raw.matchAll(/['"]([^'"]*)['"]/g)].map(x => x[1]!);
  return found.length ? found : [''];
}
function annotationArgs(raw: string, name: string): string | undefined {
  const at = raw.lastIndexOf(`@${name}`); if (at < 0) return undefined;
  const open = raw.indexOf('(', at); if (open < 0 || open > raw.indexOf('\n', at) && raw.indexOf('\n', at) >= 0) return '';
  let depth = 0; for (let i = open; i < raw.length; i++) { if (raw[i] === '(') depth++; else if (raw[i] === ')' && --depth === 0) return raw.slice(open + 1, i); }
  return raw.slice(open + 1);
}
function mapping(raw: string): { methods: HttpMethod[]; paths: string[]; notes: string[] } | undefined {
  const simple = raw.match(/@(Get|Post|Put|Delete|Patch|Request|Options|Head)Mapping\b/);
  if (!simple) return undefined;
  const kind = simple[1]!; const args = annotationArgs(raw, `${kind}Mapping`) ?? '';
  const method: HttpMethod[] = kind === 'Request' ? [...args.matchAll(/RequestMethod\.([A-Z]+)/g)].map(x => x[1] as HttpMethod).filter(x => METHODS.has(x)) : [kind.toUpperCase() as HttpMethod];
  const paths = strings(args.match(/(?:value|path)\s*=\s*(\x7B[^}]*\}|['"][^'"]*['"])/)?.[1] ?? args.match(/^\s*(\x7B[^}]*\}|['"][^'"]*['"])/)?.[1]);
  const notes = ['consumes', 'produces', 'params', 'headers'].flatMap(k => args.includes(`${k}=`) ? [`${k}: ${args.match(new RegExp(`${k}\\s*=\\s*([^,)]*)`))?.[1]?.trim()}`] : []);
  return { methods: method.length ? method : [...METHODS], paths, notes };
}
function effect(body: string, file: string, base: number): { effect: Effect; effectEvidence?: Endpoint['effectEvidence'] } {
  for (const [re, value, signal] of [[/\.(?:delete|remove|unlink)\s*\(/, 'destructive', 'delete'], [/\.(?:save|persist|insert|update|send|publish|post|put|patch|setStatus|write)\s*\(/, 'write', 'write'], [/\.(?:find|findById|get|retrieve|exchange)\s*\(/, 'read', 'read']] as const) {
    const hit = re.exec(body); if (hit?.index !== undefined) return { effect: value, effectEvidence: { filePath: file, line: base + lineOf(body, hit.index) - 1, signal: `spring:${signal}` } };
  } return { effect: 'unknown' };
}
type SecurityRule = { pattern: string; auth: Endpoint['auth'] };
function securityRules(sources: string[]): SecurityRule[] {
  const rules: SecurityRule[] = [];
  for (const source of sources) for (const match of source.matchAll(/requestMatchers\s*\(\s*"([^"]+)"\s*\)\s*\.\s*(permitAll|authenticated|hasRole|hasAuthority)\s*\(?\s*"?([^)"]*)/g)) {
    const decision = match[2]!; const detail = match[3] ? `${decision}(${match[3]})` : decision;
    rules.push({ pattern: match[1]!, auth: decision === 'permitAll' ? { type: 'none', details: `SecurityFilterChain ${detail}` } : { type: 'custom', details: `SecurityFilterChain ${detail}` } });
  }
  return rules;
}
function matchesSecurityPattern(route: string, pattern: string): boolean { return pattern === route || (pattern.endsWith('/**') && route.startsWith(pattern.slice(0, -3))); }
function params(signature: string, file: string, line: number): Endpoint['params'] {
  const out: Endpoint['params'] = [];
  const pieces: string[] = []; let depth = 0; let start = 0;
  for (let index = 0; index <= signature.length; index++) { const char = signature[index]; if (char === '(' || char === '<') depth++; else if (char === ')' || char === '>') depth--; else if ((char === ',' && depth === 0) || index === signature.length) { pieces.push(signature.slice(start, index).trim()); start = index + 1; } }
  for (const item of pieces.filter(Boolean)) {
    const name = item.match(/([A-Za-z_]\w*)\s*$/)?.[1]; if (!name) continue;
    // Remove parameter annotations before preserving the declared Java type.
    const declared = item.replace(/@[A-Za-z_]\w*(?:\s*\([^)]*\))?\s*/g, '').replace(/\bfinal\s+/g, '').trim();
    const type = declared.match(/([\w<>?, .\x5B\]]+)\s+\w+$/)?.[1]?.trim();
    const ann = item.match(/@(PathVariable|RequestParam|RequestHeader|CookieValue|RequestBody|ModelAttribute|RequestPart|MatrixVariable)\s*(?:\(([^)]*)\))?/);
    if (!ann) { if (type === 'Pageable') out.push(...['page', 'size', 'sort'].map(n => ({ name: n, in: 'query' as const, required: false, provenance: { kind: 'inferred' as const, filePath: file, line, column: 0 } }))); continue; }
    const kind = ann[1]!; const args = ann[2] ?? ''; const wire = clean(args.match(/(?:name|value)\s*=\s*(['"][^'"]+['"])/)?.[1] ?? name);
    const loc = kind === 'PathVariable' ? 'path' : kind === 'RequestBody' || kind === 'RequestPart' ? 'body' : kind === 'RequestHeader' || kind === 'CookieValue' ? 'header' : 'query';
    const optional = /required\s*=\s*false|defaultValue\s*=|Optional\s*</.test(args + type);
    out.push({ name: wire, in: loc, required: loc === 'path' ? true : !optional, ...(type ? { type } : {}), provenance: { kind: 'literal', filePath: file, line, column: 0 } });
  } return out;
}
async function walk(root: string, dir = ''): Promise<string[]> { let entries: import('node:fs').Dirent[]; try { entries = await fs.readdir(path.join(root, dir), { withFileTypes: true }); } catch { return []; } const out: string[] = []; for (const e of entries) { const rel = path.join(dir, e.name); if (e.isDirectory() && !ignored.has(e.name)) out.push(...await walk(root, rel)); else if (e.isFile() && e.name.endsWith('.java')) out.push(rel); } return out; }
async function kotlinFiles(root: string, dir = ''): Promise<string[]> { let entries: import('node:fs').Dirent[]; try { entries = await fs.readdir(path.join(root, dir), { withFileTypes: true }); } catch { return []; } const out: string[] = []; for (const e of entries) { const rel = path.join(dir, e.name); if (e.isDirectory() && !ignored.has(e.name)) out.push(...await kotlinFiles(root, rel)); else if (e.isFile() && e.name.endsWith('.kt')) out.push(rel); } return out; }
async function configurationPrefix(root: string): Promise<string> {
  const found: string[] = [];
  async function visit(dir = ''): Promise<void> { let entries: import('node:fs').Dirent[]; try { entries = await fs.readdir(path.join(root, dir), { withFileTypes: true }); } catch { return; } for (const entry of entries) { const rel = path.join(dir, entry.name); if (entry.isDirectory() && !ignored.has(entry.name)) await visit(rel); else if (entry.isFile() && /^application(?:-[\w-]+)?\.(?:properties|ya?ml)$/.test(entry.name)) found.push(rel); } }
  await visit(); let context = '', servlet = '';
  for (const rel of found) { const text = await readBoundedFile(path.join(root, rel), 'config', CONFIG_FILE_BYTES); const property = (key: string) => text.match(new RegExp(`^\\s*${key.replaceAll('.', '\\.') }\\s*[:=]\\s*([^#\\n]+)`, 'm'))?.[1]?.trim().replace(/^['"]|['"]$/g, ''); context ||= property('server.servlet.context-path') ?? ''; servlet ||= property('spring.mvc.servlet.path') ?? ''; }
  return join(context, servlet);
}
export async function detectSpring(root: string): Promise<boolean> { const files = await walk(path.resolve(root)); for (const candidate of ['pom.xml', 'build.gradle', 'build.gradle.kts']) { try { if (/spring-boot-starter-web|spring-boot-starter-webflux|spring-webmvc/.test(await readBoundedFile(path.join(root, candidate), 'manifest', CONFIG_FILE_BYTES))) return true; } catch { /* absent */ } } for (const file of files) { try { if (/@SpringBootApplication|@(Rest)?Controller\b/.test(await readBoundedFile(path.join(root, file), 'source', CONFIG_FILE_BYTES))) return true; } catch { /* unreadable */ } } return false; }
export async function scanSpring(root: string): Promise<ApiModel> {
  root = path.resolve(root); const endpoints: Endpoint[] = []; const diagnostics: Diagnostic[] = []; const files = await walk(root); const configPrefix = await configurationPrefix(root); const sources = await Promise.all(files.map(file => readBoundedFile(path.join(root, file), 'source', CONFIG_FILE_BYTES))); const rules = securityRules(sources); for (const file of await kotlinFiles(root)) diagnostics.push(createDiagnostic('MT-I001', { reason: 'Kotlin Spring sources are not yet supported' }, { file: display(root, file), line: 1, column: 0 })); const springSecurity = await Promise.all(['pom.xml', 'build.gradle', 'build.gradle.kts'].map(async f => { try { return /spring-security/.test(await readBoundedFile(path.join(root, f), 'manifest', CONFIG_FILE_BYTES)); } catch { return false; } })).then(x => x.some(Boolean));
  for (let sourceIndex = 0; sourceIndex < files.length; sourceIndex++) { const rel = files[sourceIndex]!; const source = sources[sourceIndex]!; const file = display(root, rel); try { const parsed = await parseSource('java', file, source); for (const err of parsed.errors) diagnostics.push(createDiagnostic('MT-P001', { file, reason: err.reason }, { file, line: err.line, column: err.column })); } catch { /* extraction remains safe when WASM cannot initialise */ }
    if (!/@(?:Rest)?Controller\b/.test(source)) continue;
    const classMatch = /((?:\s*@[A-Za-z_]\w*(?:\s*\([^)]*\))?\s*)*)(?:public\s+)?(?:abstract\s+)?class\s+\w+[^\x7B]*\x7B/m.exec(source); if (!classMatch) continue;
    const prefix = mapping(classMatch[1]!)?.paths ?? strings(annotationArgs(classMatch[1]!, 'RequestMapping'));
    const remainder = source.slice((classMatch.index ?? 0) + classMatch[0].length); const methodRe = /((?:\s*@[A-Za-z_]\w*(?:\s*\([^)]*\))?\s*)+)\s*(?:public|protected|private)?\s*[\w<>?, .\x5B\]]+\s+(\w+)\s*\(([\s\S]*?)\)\s*\x7B/gm;
    for (const m of remainder.matchAll(methodRe)) { const map = mapping(m[1]!); if (!map) continue; const start = (classMatch.index ?? 0) + classMatch[0].length + (m.index ?? 0); let depth = 1, end = start + m[0].length; for (; end < source.length && depth; end++) { if (source[end] === '{') depth++; else if (source[end] === '}') depth--; } const body = source.slice(start, end); const annotationAuth = /@PermitAll\b/.test(m[1]!) ? { type: 'none' as const, details: 'method @PermitAll' } : /@(Secured|PreAuthorize|RolesAllowed)\b/.test(m[1]!) ? { type: 'custom' as const, details: 'method security annotation' } : undefined;
      for (const a of prefix) for (const b of map.paths) for (const method of map.methods) { const route = join(configPrefix, a, b); const auth = annotationAuth ?? rules.find(rule => matchesSecurityPattern(route, rule.pattern))?.auth ?? (springSecurity ? { type: 'unknown' as const, details: 'Spring Security dependency found; no literal matching rule resolved' } : { type: 'unknown' as const, details: 'no auth evidence found; a proxy or gateway may still protect it.' }); endpoints.push({ id: generateEndpointId(method, route), method, path: route, auth, ...effect(body, file, lineOf(source, start)), params: params(m[3]!, file, lineOf(source, start)), responses: [], middleware: [], provenance: { kind: 'literal', filePath: file, line: lineOf(source, start), column: 0 }, confidence: 'confirmed', ...(map.notes.length ? { description: map.notes.join('; ') } : {}) }); }
    }
  }
  return { modelVersion: '1.2.0', project: { name: path.basename(root), framework: 'spring', language: 'java', root }, endpoints: sortEndpoints(endpoints), diagnostics };
}
