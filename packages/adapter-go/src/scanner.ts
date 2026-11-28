import { promises as fs } from 'node:fs';
import path from 'node:path';
import { generateEndpointId, sortEndpoints, type ApiModel, type Endpoint, type HttpMethod } from '@mantis/core';

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'];
const SKIP = new Set(['vendor', '.git', 'node_modules', 'dist', 'build', 'coverage', '.worktrees']);
const NO_AUTH = 'no auth evidence found; A proxy or gateway may still protect it.';

async function sources(root: string, relative = ''): Promise<string[]> {
  let entries: import('node:fs').Dirent[];
  try { entries = await fs.readdir(path.join(root, relative), { withFileTypes: true }); } catch { return []; }
  const files: string[] = [];
  for (const entry of entries) {
    const next = path.join(relative, entry.name);
    if (entry.isDirectory() && !SKIP.has(entry.name)) files.push(...await sources(root, next));
    else if (entry.isFile() && entry.name.endsWith('.go') && !entry.name.endsWith('_test.go')) files.push(next);
  }
  return files;
}

function lineOf(source: string, index: number): number { return source.slice(0, index).split('\n').length; }

function handlerMethods(source: string, handler: string): HttpMethod[] | undefined {
  const declaration = new RegExp(`func\\s+(?:\\([^)]*\\)\\s*)?${handler}\\s*\\(`).exec(source);
  if (!declaration || declaration.index === undefined) return undefined;
  const open = source.indexOf('{', declaration.index);
  if (open < 0) return undefined;
  let depth = 0; let end = open;
  for (; end < source.length; end++) {
    if (source[end] === '{') depth++;
    else if (source[end] === '}' && --depth === 0) break;
  }
  const body = source.slice(open + 1, end);
  const found = [...body.matchAll(/http\.Method(Get|Post|Put|Patch|Delete|Options|Head)/g)]
    .map((match) => match[1]!.toUpperCase() as HttpMethod);
  return found.length ? [...new Set(found)] : undefined;
}

function pattern(raw: string, source: string, handler: string): { path: string; methods: HttpMethod[]; uncertain: boolean } {
  const explicit = raw.match(/^(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s+(.+)$/);
  if (explicit) return { path: explicit[2]!, methods: [explicit[1] as HttpMethod], uncertain: raw.endsWith('/') };
  const inferred = handlerMethods(source, handler);
  return { path: raw, methods: inferred ?? METHODS, uncertain: !inferred || raw.endsWith('/') };
}

function endpoint(file: string, source: string, index: number, rawPath: string, handler: string): Endpoint[] {
  const route = pattern(rawPath, source, handler);
  return route.methods.map((method) => ({
    id: generateEndpointId(method, route.path), method, path: route.path,
    auth: { type: 'unknown', details: NO_AUTH }, effect: 'unknown', params: [], middleware: [], responses: [],
    provenance: { kind: 'literal', filePath: file, line: lineOf(source, index), column: 0, snippet: rawPath },
    confidence: route.uncertain ? 'uncertain' : 'confirmed',
    ...(route.uncertain ? { confidenceReason: 'MT-R005' as const } : {}),
  }));
}

function netHTTP(file: string, source: string): Endpoint[] {
  const output: Endpoint[] = [];
  const mounted = new Map<string, string>();
  for (const match of source.matchAll(/\b\w+\.Handle\s*\(\s*"([^"]+)"\s*,\s*http\.StripPrefix\s*\(\s*"[^"]+"\s*,\s*(\w+)/g)) {
    mounted.set(match[2]!, match[1]!.replace(/\/$/, ''));
  }
  const registrations = /\b(http|[A-Za-z_]\w*)\.Handle(Func)?\s*\(\s*"([^"]+)"\s*,\s*([^\n\)]+)/g;
  for (const match of source.matchAll(registrations)) {
    const rawHandler = match[4]?.trim() ?? '';
    if (rawHandler.startsWith('http.StripPrefix')) continue;
    const handler = rawHandler.match(/(?:http\.)?HandlerFunc\((\w+)\)/)?.[1] ?? rawHandler.match(/\w+/)?.[0] ?? '';
    const local = match[3]!;
    const prefix = mounted.get(match[1]!);
    const explicit = local.match(/^(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s+(.+)$/);
    const fullPath = prefix
      ? explicit
        ? `${explicit[1]} ${`${prefix}/${explicit[2]!.replace(/^\//, '')}`.replace(/\/+/g, '/')}`
        : `${prefix}/${local.replace(/^\//, '')}`.replace(/\/+/g, '/')
      : local;
    output.push(...endpoint(file, source, match.index ?? 0, fullPath, handler));
  }
  return output;
}

function join(prefix: string, value: string): string { return `${prefix}/${value.replace(/^\//, '')}`.replace(/\/+/g, '/'); }

function gin(file: string, source: string): Endpoint[] {
  const prefixes = new Map<string, string>();
  for (const match of source.matchAll(/\b(\w+)\s*:=\s*gin\.(?:Default|New)\s*\(/g)) prefixes.set(match[1]!, '');
  for (const match of source.matchAll(/\b(\w+)\s*:=\s*(\w+)\.Group\s*\(\s*"([^"]+)"/g)) {
    prefixes.set(match[1]!, join(prefixes.get(match[2]!) ?? '', match[3]!));
  }
  const output: Endpoint[] = [];
  const calls = /\b(\w+)\.(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD|Any)\s*\(\s*"([^"]+)"\s*,\s*([^,\)\n]+)/g;
  for (const match of source.matchAll(calls)) {
    if (!prefixes.has(match[1]!)) continue;
    const methods = match[2] === 'Any' ? METHODS : [match[2] as HttpMethod];
    const handler = match[4]!.trim().match(/\w+/)?.[0] ?? '';
    for (const method of methods) output.push(...endpoint(file, source, match.index ?? 0, `${method} ${join(prefixes.get(match[1]!)!, match[3]!)}`, handler));
  }
  return output;
}

function chi(file: string, source: string): Endpoint[] {
  const prefixes = new Map<string, string>();
  for (const match of source.matchAll(/\b(\w+)\s*:=\s*chi\.NewRouter\s*\(/g)) prefixes.set(match[1]!, '');
  for (const match of source.matchAll(/\b(\w+)\.Route\s*\(\s*"([^"]+)"/g)) prefixes.set(match[1]!, join(prefixes.get(match[1]!) ?? '', match[2]!));
  const output: Endpoint[] = [];
  const calls = /\b(\w+)\.(Get|Post|Put|Patch|Delete|Options|Head|Method(?:Func)?)\s*\(\s*"([^"]+)"\s*,\s*([^,\)\n]+)/g;
  for (const match of source.matchAll(calls)) {
    if (!prefixes.has(match[1]!)) continue;
    const name = match[2]!;
    if (name.startsWith('Method')) continue;
    const handler = match[4]!.trim().match(/\w+/)?.[0] ?? '';
    output.push(...endpoint(file, source, match.index ?? 0, `${name.slice(0, 1).toUpperCase()}${name.slice(1).toUpperCase()} ${join(prefixes.get(match[1]!)!, match[3]!)}`, handler));
  }
  return output;
}

function echo(file: string, source: string): Endpoint[] {
  const prefixes = new Map<string, string>();
  for (const match of source.matchAll(/\b(\w+)\s*:=\s*echo\.New\s*\(/g)) prefixes.set(match[1]!, '');
  for (const match of source.matchAll(/\b(\w+)\s*:=\s*(\w+)\.Group\s*\(\s*"([^"]+)"/g)) prefixes.set(match[1]!, join(prefixes.get(match[2]!) ?? '', match[3]!));
  const output: Endpoint[] = [];
  const calls = /\b(\w+)\.(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD|Any)\s*\(\s*"([^"]+)"\s*,\s*([^,\)\n]+)/g;
  for (const match of source.matchAll(calls)) {
    if (!prefixes.has(match[1]!)) continue;
    const methods = match[2] === 'Any' ? METHODS : [match[2] as HttpMethod];
    const handler = match[4]!.trim().match(/\w+/)?.[0] ?? '';
    for (const method of methods) output.push(...endpoint(file, source, match.index ?? 0, `${method} ${join(prefixes.get(match[1]!)!, match[3]!)}`, handler));
  }
  return output;
}

export async function scanGo(root: string): Promise<ApiModel> {
  const absolute = path.resolve(root);
  const endpoints: Endpoint[] = [];
  for (const relative of await sources(absolute)) {
    const source = await fs.readFile(path.join(absolute, relative), 'utf8');
    const file = relative.split(path.sep).join('/');
    endpoints.push(...netHTTP(file, source), ...gin(file, source), ...chi(file, source), ...echo(file, source));
  }
  const unique = new Map<string, Endpoint>();
  for (const item of endpoints) unique.set(item.id, item);
  return { modelVersion: '1.2.0', project: { framework: 'go', language: 'go', root: absolute }, endpoints: sortEndpoints([...unique.values()]), diagnostics: [] };
}
