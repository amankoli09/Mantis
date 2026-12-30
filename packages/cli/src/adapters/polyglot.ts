import path from 'node:path';
import { promises as fs } from 'node:fs';
import { parseSource, type ParserLanguage, type SyntaxNode } from '@mantis/parser-wasm';
import { CONFIG_FILE_BYTES, readBoundedFile, generateEndpointId, sortEndpoints, type ApiModel, type Endpoint, type FrameworkAdapter, type HttpMethod, type Diagnostic } from '@mantis/core';

type Stack = 'aspnet' | 'laravel' | 'rails';
const extensions: Record<Stack, string> = { aspnet: '.cs', laravel: '.php', rails: '.rb' };
const languages: Record<Stack, ParserLanguage> = { aspnet: 'c_sharp', laravel: 'php', rails: 'ruby' };
const excluded = new Set(['.git', 'node_modules', 'vendor', 'bin', 'obj', 'dist', 'build', 'tmp', 'log', 'test', 'tests', 'spec', 'storage']);
const verbs = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const field = (node: SyntaxNode, name: string) => node.childByFieldName(name)?.text ?? '';
const descendants = (node: SyntaxNode, type: string) => node.descendantsOfType(type).reverse();
const join = (...parts: string[]) => '/' + parts.join('/').split('/').filter(Boolean).join('/');
const literal = (text: string): string | undefined => {
  const match = text.trim().match(/^(['"])([^'"\n\r$]*)\1$/);
  return match?.[2];
};
function stringArg(node?: SyntaxNode): string | undefined {
  if (!node) return undefined;
  const raw = node.text.trim().replace(/^\(/, '').replace(/\)$/, '');
  return literal(raw);
}
async function files(root: string, extension: string): Promise<string[]> {
  const result: string[] = [];
  async function visit(dir: string): Promise<void> {
    const entries = await fs.readdir(path.join(root, dir), { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const relative = path.join(dir, entry.name);
      if (entry.isDirectory() && !excluded.has(entry.name) && !entry.name.startsWith('.')) await visit(relative);
      else if (entry.isFile() && entry.name.endsWith(extension)) result.push(relative);
    }
  }
  await visit('');
  return result;
}
async function manifestMatches(root: string, file: string, pattern: RegExp): Promise<boolean> {
  try { return pattern.test(await readBoundedFile(path.join(root, file), 'manifest', CONFIG_FILE_BYTES)); }
  catch { return false; }
}
export async function detectPolyglot(root: string, stack: Stack): Promise<boolean> {
  if (stack === 'laravel') return manifestMatches(root, 'composer.json', /"laravel\/framework"\s*:/);
  if (stack === 'rails') return manifestMatches(root, 'Gemfile', /\bgem\s*\(?\s*['"]rails['"]/);
  const entries = await files(root, '.csproj');
  for (const file of entries) if (await manifestMatches(root, file, /Microsoft\.NET\.Sdk\.Web|Microsoft\.AspNetCore/)) return true;
  return false;
}
function args(node: SyntaxNode): SyntaxNode[] {
  const list = node.childByFieldName('arguments') ?? node.children.find(n => n.type === 'arguments' || n.type === 'argument_list');
  return list?.children.map(n => n.type === 'argument' ? n.children[0] ?? n : n) ?? [];
}
function ancestors(node: SyntaxNode): SyntaxNode[] {
  const result: SyntaxNode[] = [];
  for (let p = node.parent; p; p = p.parent) result.push(p);
  return result;
}
function authFrom(text: string): Endpoint['auth'] {
  if (/AllowAnonymous|skip_before_action/.test(text)) return { type: 'none', details: 'Anonymous access annotation' };
  if (/Authorize|RequireAuthorization|\bauth(?:enticate|orize)?\b|authenticate_user!|middleware\s*\([^)]*auth/i.test(text)) return { type: 'custom', details: 'Framework authentication evidence' };
  return { type: 'unknown' };
}
function pathParams(route: string): Endpoint['params'] {
  return [...route.matchAll(/:([A-Za-z_][\w]*)(\*)?/g)].map(m => ({ name: m[1]!, in: 'path', required: true, ...(m[2] ? { catchAll: true } : {}) }));
}
function normalizeRoute(route: string): string {
  return route.replace(/\{\*{1,2}([A-Za-z_][\w]*)\}/g, ':$1*').replace(/\{([A-Za-z_][\w]*)(?:[^}]*)\}/g, ':$1').replace(/(^|\/)\*([A-Za-z_][\w]*)/g, '$1:$2*');
}
export async function scanPolyglot(root: string, stack: Stack): Promise<ApiModel> {
  root = path.resolve(root);
  const endpoints: Endpoint[] = [];
  const diagnostics: Diagnostic[] = [];
  const candidates = await files(root, extensions[stack]);
  for (const file of candidates) {
    if (stack === 'laravel' && !/(^|[/\\])routes[/\\]/.test(file)) continue;
    if (stack === 'rails' && file !== path.join('config', 'routes.rb')) continue;
    let source: string;
    try { source = await readBoundedFile(path.join(root, file), 'source', CONFIG_FILE_BYTES); }
    catch (error) {
      diagnostics.push({ code: 'MT-P001', severity: 'warning', file, message: String(error) });
      continue;
    }
    const parsed = await parseSource(languages[stack], file, source);
    diagnostics.push(...parsed.errors.map(e => ({ code: 'MT-P001' as const, severity: 'warning' as const, file, line: e.line, message: e.reason })));
    const display = path.relative(process.cwd(), path.join(root, file)).split(path.sep).join('/');
    const unresolved = (node: SyntaxNode) => diagnostics.push({
      code: 'MT-R003', severity: 'info', file: display, line: node.line,
      message: 'Dynamic route could not be resolved',
    });
    const add = (verb: string, route: string, node: SyntaxNode, authText: string) => {
      if ((route.match(/\(\//g)?.length ?? 0) > 8) { unresolved(node); return; }
      const optional = route.match(/\/?\((\/[^()]*)\)/);
      if (optional) {
        const prefix = route.slice(0, optional.index);
        const suffix = route.slice(optional.index! + optional[0].length);
        add(verb, prefix + optional[1] + suffix, node, authText);
        add(verb, prefix + suffix, node, authText);
        return;
      }
      const method = verb.toUpperCase() as HttpMethod;
      if (!verbs.has(method)) return;
      const normalized = normalizeRoute(join(route));
      if (/[{}$?#()]/.test(normalized)) {
        diagnostics.push({ code: 'MT-R003', severity: 'info', file: display, line: node.line, message: 'Dynamic route could not be resolved' });
        return;
      }
      const id = generateEndpointId(method, normalized);
      if (endpoints.some(e => e.id === id)) return;
      endpoints.push({ id, method, path: normalized, auth: authFrom(authText),
        effect: method === 'DELETE' ? 'destructive' : ['GET', 'HEAD', 'OPTIONS'].includes(method) ? 'read' : 'write',
        params: pathParams(normalized), responses: [], middleware: [],
        provenance: { kind: 'literal', filePath: display, line: node.line, column: node.column }, confidence: 'confirmed' });
    };
    if (stack === 'aspnet') {
      for (const cls of descendants(parsed.root, 'class_declaration')) {
        const name = field(cls, 'name').replace(/Controller$/, '');
        const attrs = cls.children.filter(n => n.type === 'attribute_list').map(n => n.text).join(' ');
        const prefix = attrs.match(/\bRoute\s*\(\s*"([^"]*)"/)?.[1] ?? '';
        for (const member of descendants(cls, 'method_declaration')) {
          const attributes = member.children.filter(n => n.type === 'attribute_list').map(n => n.text).join(' ');
          const memberRoute = attributes.match(/\bRoute\s*\(\s*"([^"]*)"/)?.[1];
          const routes = [...attributes.matchAll(/\bHttp(Get|Post|Put|Patch|Delete|Head|Options)(?:\s*\(\s*"([^"]*)"[^)]*\))?/gi)];
          for (const match of routes) {
            if (match[2] === undefined && /^\s*\(/.test(attributes.slice(match.index! + match[0].length))) {
              unresolved(member);
              continue;
            }
            const raw = match[2] ?? memberRoute ?? '';
            const route = raw.startsWith('/') || raw.startsWith('~/') ? raw.replace(/^~/, '') : join(prefix, raw);
            add(match[1]!, route.replace(/\[controller\]/gi, name).replace(/\[action\]/gi, field(member, 'name')), member, attrs + ' ' + attributes);
          }
        }
      }
      const groups = new Map<string, string>();
      for (const node of descendants(parsed.root, 'variable_declarator')) {
        const match = node.text.match(/^(\w+)\s*=\s*(\w+)\.MapGroup\(\s*"([^"]+)"/);
        if (match) groups.set(match[1]!, join(groups.get(match[2]!) ?? '', match[3]!));
      }
      for (const node of descendants(parsed.root, 'invocation_expression')) {
        const match = field(node, 'function').match(/^(\w+)\.Map(Get|Post|Put|Patch|Delete|Head|Options)$/);
        if (!match) continue;
        const route = stringArg(args(node)[0]);
        if (route !== undefined) add(match[2]!, join(groups.get(match[1]!) ?? '', route), node, node.parent?.text ?? '');
        else unresolved(node);
      }
    } else if (stack === 'laravel') {
      const calls = [...descendants(parsed.root, 'scoped_call_expression'), ...descendants(parsed.root, 'member_call_expression')];
      for (const node of calls) {
        const method = field(node, 'name').toLowerCase();
        if (!verbs.has(method.toUpperCase()) && !['resource', 'apiresource'].includes(method)) continue;
        if (node.type !== 'scoped_call_expression' || field(node, 'scope') !== 'Route') continue;
        const route = stringArg(args(node)[0]);
        if (route === undefined) { unresolved(node); continue; }
        const parents = ancestors(node);
        const prefixes: string[] = [];
        let evidence = '';
        for (const parent of parents) {
          if (parent.type !== 'member_call_expression' && parent.type !== 'scoped_call_expression') continue;
          const parentName = field(parent, 'name');
          if (parentName === 'group') {
            const head = parent.text.slice(0, parent.text.indexOf('function') >= 0 ? parent.text.indexOf('function') : 200);
            const prefix = head.match(/\bprefix\(\s*['"]([^'"]*)['"]\s*\)/)?.[1];
            if (prefix) prefixes.unshift(prefix);
            evidence += head;
          }
        }
        const full = join(...prefixes, route);
        if (method === 'resource' || method === 'apiresource') {
          const resource = node.parent?.text ?? node.text;
          const only = resource.match(/->only\(\s*\[([^\]]*)\]/)?.[1];
          const except = resource.match(/->except\(\s*\[([^\]]*)\]/)?.[1];
          const actions = [
            ['index', 'GET', ''], ['store', 'POST', ''], ['show', 'GET', '/:id'],
            ['update', 'PUT', '/:id'], ['update', 'PATCH', '/:id'], ['destroy', 'DELETE', '/:id'],
            ...(method === 'resource' ? [['create', 'GET', '/create'], ['edit', 'GET', '/:id/edit']] : []),
          ];
          for (const [action, verb, suffix] of actions) {
            if (only && !only.includes(`'${action}'`) && !only.includes(`"${action}"`)) continue;
            if (except && (except.includes(`'${action}'`) || except.includes(`"${action}"`))) continue;
            add(verb!, full + suffix, node, evidence + resource);
          }
        } else add(method, full, node, evidence + (node.parent?.text ?? ''));
      }
    } else {
      for (const node of descendants(parsed.root, 'call')) {
        const method = field(node, 'method');
        if (method === 'draw') {
          unresolved(node);
          continue;
        }
        if (!verbs.has(method.toUpperCase()) && !['resources', 'resource'].includes(method)) continue;
        const values = args(node);
        const route = stringArg(values[0]) ?? values[0]?.text.match(/^:(\w+)$/)?.[1];
        if (!route) { unresolved(node); continue; }
        const prefixes: string[] = [];
        for (const parent of ancestors(node)) {
          if (parent.type !== 'call') continue;
          const kind = field(parent, 'method');
          if (kind === 'namespace' || kind === 'scope') {
            const value = args(parent)[0];
            const prefix = stringArg(value) ?? value?.text.match(/^:(\w+)$/)?.[1];
            if (prefix) prefixes.unshift(prefix);
          } else if (kind === 'resources' || kind === 'resource') {
            const resource = args(parent)[0]?.text.match(/^:(\w+)$/)?.[1];
            if (resource) prefixes.unshift(kind === 'resources' ? `${resource}/:${resource.replace(/s$/, '')}_id` : resource);
          }
        }
        const base = join(...prefixes, route);
        if (method === 'resources' || method === 'resource') {
          const id = method === 'resources' ? '/:id' : '';
          const actions = [
            ...(method === 'resources' ? [['index', 'GET', '']] : []),
            ['create', 'POST', ''], ['show', 'GET', id], ['update', 'PATCH', id],
            ['update', 'PUT', id], ['destroy', 'DELETE', id], ['new', 'GET', '/new'], ['edit', 'GET', id + '/edit'],
          ];
          const only = values.find(n => n.text.startsWith('only:'))?.text;
          const except = values.find(n => n.text.startsWith('except:'))?.text;
          for (const [action, verb, suffix] of actions) {
            if (only && !new RegExp(`\\b${action}\\b`).test(only)) continue;
            if (except && new RegExp(`\\b${action}\\b`).test(except)) continue;
            add(verb!, base + suffix, node, '');
          }
        } else add(method, base, node, '');
      }
    }
  }
  return { modelVersion: '1.2.0', project: { root, name: path.basename(root), framework: stack, language: languages[stack] }, endpoints: sortEndpoints(endpoints), diagnostics };
}
export class PolyglotAdapter implements FrameworkAdapter {
  constructor(readonly name: Stack) {}
  detect(root: string) { return detectPolyglot(root, this.name); }
  scan(root: string) { return scanPolyglot(root, this.name); }
}
