import { promises as fs } from 'node:fs';
import path from 'node:path';
import { generateEndpointId, sortEndpoints, type ApiModel, type Endpoint, type HttpMethod } from '@mantis/core';
import { parseSource } from '@mantis/parser-wasm';

const METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']);
const SKIP = new Set(['.git', '.venv', 'venv', '__pycache__', 'node_modules', 'dist', 'build']);

async function pythonFiles(root: string, relative = ''): Promise<string[]> {
  let entries: import('node:fs').Dirent[];
  try { entries = await fs.readdir(path.join(root, relative), { withFileTypes: true }); } catch { return []; }
  const files: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const child = path.join(relative, entry.name);
    if (entry.isDirectory() && !SKIP.has(entry.name)) files.push(...await pythonFiles(root, child));
    else if (entry.isFile() && entry.name.endsWith('.py')) files.push(child);
  }
  return files;
}

function methodsFor(source: string, handler: string): HttpMethod[] {
  const matcher = new RegExp(`((?:^[ \\t]*@[^\\n]+\\n)*)^[ \\t]*(?:async\\s+)?def\\s+${handler}\\s*\\(`, 'm');
  const decorators = matcher.exec(source)?.[1] ?? '';
  const methods = [...decorators.matchAll(/@require_http_methods\s*\(\s*\[([^\]]+)]\s*\)/g)].flatMap(m => [...m[1]!.matchAll(/['\"]([A-Z]+)['\"]/g)].map(x => x[1]!));
  if (/@require_GET\b/.test(decorators)) methods.push('GET');
  if (/@require_POST\b/.test(decorators)) methods.push('POST');
  if (/@require_safe\b/.test(decorators)) methods.push('GET', 'HEAD');
  return (methods.length ? methods : ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']).filter((value): value is HttpMethod => METHODS.has(value as HttpMethod));
}

function routePath(raw: string, regex: boolean): { path: string; params: string[] } {
  const params: string[] = [];
  let value = raw;
  if (regex) {
    value = value.replace(/^\^|\$$/g, '').replace(/\(\?P<([A-Za-z_]\w*)>[^)]+\)/g, (_, name) => { params.push(name); return `:${name}`; });
  } else value = value.replace(/<(?:(?:int|str|slug|uuid|path):)?([A-Za-z_]\w*)>/g, (_, name) => { params.push(name); return `:${name}`; });
  return { path: '/' + value.replace(/^\/+|\/+$/g, ''), params };
}

export async function scanDjango(root: string): Promise<ApiModel> {
  const absolute = path.resolve(root); const endpoints: Endpoint[] = [];
  const sources = new Map<string, string>();
  for (const file of await pythonFiles(absolute)) sources.set(file, await fs.readFile(path.join(absolute, file), 'utf8'));
  const handlers = [...sources.values()].join('\n');
  for (const [file, source] of sources) {
    if (!/(?:^|\/)urls\.py$/.test(file)) continue;
    parseSource('python', source);
    for (const match of source.matchAll(/\b(path|re_path)\s*\(\s*(?:r)?['\"]([^'\"]+)['\"]\s*,\s*([A-Za-z_]\w*)/g)) {
      const line = source.slice(0, match.index).split('\n').length; const resolved = routePath(match[2]!, match[1] === 're_path');
      const methods = methodsFor(handlers, match[3]!);
      for (const method of methods) endpoints.push({ id: generateEndpointId(method, resolved.path), method, path: resolved.path, auth: { type: 'unknown', details: 'no auth evidence found; A proxy or gateway may still protect it.' }, effect: 'unknown', params: resolved.params.map(name => ({ name, in: 'path', required: true })), responses: [], middleware: [], provenance: { kind: 'literal', filePath: file.split(path.sep).join('/'), line, column: 0 }, confidence: methods.length === 7 ? 'uncertain' : 'confirmed', ...(methods.length === 7 ? { confidenceReason: 'MT-R003' as const } : {}) });
    }
  }
  return { modelVersion: '1.2.0', project: { framework: 'django', language: 'python', root }, endpoints: sortEndpoints(endpoints), diagnostics: [] };
}
