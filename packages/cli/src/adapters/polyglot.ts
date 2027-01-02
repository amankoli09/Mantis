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
type AspNetGroup = { prefix: string; auth: string };
const aspNetRoot: AspNetGroup = { prefix: '', auth: '' };
const groupConventions = new Set([
  'RequireAuthorization', 'AllowAnonymous', 'WithTags', 'WithMetadata',
  'WithOpenApi', 'WithDescription', 'WithSummary', 'AddEndpointFilter',
  'AddEndpointFilterFactory', 'RequireCors', 'RequireRateLimiting',
  'ExcludeFromDescription',
]);

function aspNetCall(node: SyntaxNode | undefined) {
  if (node?.type !== 'invocation_expression') return undefined;
  const fn = node.childByFieldName('function');
  if (fn?.type !== 'member_access_expression') return undefined;
  const receiver = fn.childByFieldName('expression');
  const name = fn.childByFieldName('name')?.text;
  return receiver && name ? { receiver, name, member: fn } : undefined;
}

function aspNetArgument(node: SyntaxNode, name: string) {
  const list = node.children.find(child => child.type === 'argument_list');
  const values = list?.children.filter(child => child.type === 'argument') ?? [];
  const named = values.find(arg => arg.children.some(child =>
    child.type === 'name_colon' && child.children[0]?.text === name));
  const first = named ?? values[0];
  if (!named && first?.children.some(child => child.type === 'name_colon')) return undefined;
  return first?.children.filter(child => child.type !== 'name_colon' && child.type !== 'comment').at(-1);
}

type AspNetBinding = { group?: AspNetGroup; constant?: string };
type AspNetBindings = Map<string, AspNetBinding>;

function aspNetString(node: SyntaxNode | undefined, visible: AspNetBindings[], depth = 0): string | undefined {
  if (!node || depth >= 64) return undefined;
  // Escaped strings need decoding and can change the actual runtime prefix.
  if (node.type === 'string_literal') return node.text.includes('\\') ? undefined : literal(node.text);
  if (node.type === 'identifier') return visible.find(scope => scope.has(node.text))?.get(node.text)?.constant;
  if (node.type === 'parenthesized_expression') return aspNetString(node.children[0], visible, depth + 1);
  if (node.type !== 'binary_expression' || field(node, 'operator') !== '+') return undefined;
  const left = aspNetString(node.childByFieldName('left'), visible, depth + 1);
  const right = aspNetString(node.childByFieldName('right'), visible, depth + 1);
  if (left === undefined || right === undefined || left.length + right.length > CONFIG_FILE_BYTES) return undefined;
  return left + right;
}

const aspNetBuilderType = /(?:^|\.)(?:RouteGroupBuilder|IEndpointRouteBuilder)$/;

function aspNetRegistration(node: SyntaxNode) {
  const parameters = node.childByFieldName('parameters')?.children.filter(child => child.type === 'parameter') ?? [];
  const parameter = parameters[0];
  if (parameters.length !== 1 || !parameter || !aspNetBuilderType.test(field(parameter, 'type'))) return undefined;
  if (field(node, 'type') !== 'void' || node.childByFieldName('body')?.type !== 'block') return undefined;
  const extension = node.type === 'method_declaration';
  if (extension && (
    !node.children.some(child => child.type === 'modifier' && child.text === 'static') ||
    !parameter.children.some(child => child.type === 'parameter_modifier' && child.text === 'this')
  )) return undefined;
  return { node, extension, name: field(node, 'name'), parameter: field(parameter, 'name'),
    scope: node.parent?.type === 'global_statement' ? node.parent.parent?.raw.id : node.parent?.raw.id };
}

function scanAspNetMinimalRoutes(
  root: SyntaxNode,
  add: (verb: string, route: string, node: SyntaxNode, authText: string) => void,
  unresolved: (node: SyntaxNode) => void,
) {
  type Scopes = Map<number, AspNetBindings>;
  const registrations = new Map<number, NonNullable<ReturnType<typeof aspNetRegistration>>>();
  for (const type of ['method_declaration', 'local_function_statement']) {
    for (const node of descendants(root, type)) {
      const registration = aspNetRegistration(node);
      if (registration) registrations.set(node.raw.id, registration);
    }
  }
  const registrationsByName = new Map<string, NonNullable<ReturnType<typeof aspNetRegistration>>[]>();
  for (const registration of registrations.values()) {
    const candidates = registrationsByName.get(registration.name) ?? [];
    candidates.push(registration);
    registrationsByName.set(registration.name, candidates);
  }
  const scopeTypes = new Set(['compilation_unit', 'block', 'switch_section',
    'method_declaration', 'local_function_statement', 'lambda_expression', 'anonymous_method_expression']);
  const bindings = (parents: SyntaxNode[], scopes: Scopes) => parents.filter(parent => scopeTypes.has(parent.type))
    .map(parent => {
      let scope = scopes.get(parent.raw.id);
      if (!scope) { scope = new Map(); scopes.set(parent.raw.id, scope); }
      return scope;
    });
  const resolve = (receiver: SyntaxNode, visible: AspNetBindings[], depth = 0): AspNetGroup | undefined => {
    if (depth >= 64) return undefined;
    if (receiver.type === 'identifier') {
      const scope = visible.find(set => set.has(receiver.text));
      return scope ? scope.get(receiver.text)?.group : aspNetRoot;
    }
    const call = aspNetCall(receiver);
    if (!call) return undefined;
    const parent = resolve(call.receiver, visible, depth + 1);
    if (!parent) return undefined;
    if (call.name === 'MapGroup') {
      const prefix = aspNetString(aspNetArgument(receiver, 'prefix'), visible);
      return prefix === undefined ? undefined : { prefix: join(parent.prefix, prefix), auth: parent.auth };
    }
    if (!groupConventions.has(call.name)) return undefined;
    const auth = ['RequireAuthorization', 'AllowAnonymous'].includes(call.name) ? ' ' + call.name : '';
    return { prefix: parent.prefix, auth: parent.auth + auth };
  };

  const declarations = ['variable_declarator', 'parameter', 'assignment_expression', 'invocation_expression']
    .flatMap(type => descendants(root, type))
    .sort((a, b) => a.raw.startIndex - b.raw.startIndex || b.raw.endIndex - a.raw.endIndex);
  const events = new Map<number, Array<{ node: SyntaxNode; parents: SyntaxNode[] }>>();
  for (const node of declarations) {
    const parents = ancestors(node);
    const owner = parents.find(parent => registrations.has(parent.raw.id))?.raw.id ?? root.raw.id;
    const entries = events.get(owner) ?? [];
    entries.push({ node, parents });
    events.set(owner, entries);
  }

  const active = new Set<number>();
  let expansions = 0;
  const visit = (owner: number, scopes: Scopes) => {
    active.add(owner);
    for (const { node, parents } of events.get(owner) ?? []) {
      const call = aspNetCall(node);
      const method = call?.name.match(/^Map(Get|Post|Put|Patch|Delete|Head|Options)$/)?.[1];
      const visible = bindings(parents, scopes);
      if (node.type === 'invocation_expression' && !method) {
        const fn = node.childByFieldName('function');
        const name = call?.name ?? (fn?.type === 'identifier' ? fn.text : '');
        const candidates = registrationsByName.get(name)?.filter(candidate => candidate.extension
          ? !!call
          : !call && parents.some(parent => parent.raw.id === candidate.scope));
        if (!candidates?.length) continue;
        const target = candidates.length === 1 ? candidates[0] : undefined;
        const argumentsList = args(node).filter(argument => argument.type !== 'comment');
        const receiver = target?.extension
          ? argumentsList.length === 0 ? call?.receiver : undefined
          : argumentsList.length === 1 && target ? aspNetArgument(node, target.parameter) : undefined;
        const group = receiver ? resolve(receiver, visible) : undefined;
        if (!target || !group || active.has(target.node.raw.id) || active.size >= 64 || expansions >= 256) {
          unresolved(node);
          continue;
        }
        expansions++;
        const nestedScopes = new Map(scopes);
        nestedScopes.set(target.node.raw.id, new Map([[target.parameter, { group }]]));
        visit(target.node.raw.id, nestedScopes);
        continue;
      }
      if (node.type === 'parameter') {
        const name = field(node, 'name');
        if (name && aspNetBuilderType.test(field(node, 'type')) && !visible[0]?.has(name)) {
          visible[0]?.set(name, {});
        }
        continue;
      }
      if (node.type === 'variable_declarator') {
        const name = node.children.find(child => child.type === 'identifier')?.text;
        const value = node.children.find(child => child.type === 'equals_value_clause')?.children[0];
        const type = node.parent?.childByFieldName('type')?.text ?? '';
        const isGroup = aspNetBuilderType.test(type);
        const unresolvedGroup = isGroup || value?.type === 'identifier' ||
          groupConventions.has(aspNetCall(value)?.name ?? '') ||
          /\.\s*MapGroup\s*\(/.test(value?.text ?? '');
        if (name) {
          const group = value ? resolve(value, visible) : undefined;
          const isConstant = ['string', 'System.String'].includes(type) &&
            node.parent?.parent?.children.some(child => child.type === 'modifier' && child.text === 'const');
          visible[0]?.set(name, {
            group: group ?? (unresolvedGroup ? undefined : aspNetRoot),
            constant: isConstant ? aspNetString(value, visible) : undefined,
          });
        }
        continue;
      }
      if (node.type === 'assignment_expression') {
        const name = node.childByFieldName('left');
        if (name?.type === 'identifier') {
          const scope = visible.find(set => set.has(name.text));
          const value = node.childByFieldName('right');
          if (scope && (scope.get(name.text)?.group !== aspNetRoot || (value && /\.\s*MapGroup\s*\(/.test(value.text)))) {
            scope.set(name.text, {});
          }
        }
        continue;
      }
      if (!call || !method) continue;
      const group = resolve(call.receiver, visible);
      const pattern = aspNetString(aspNetArgument(node, 'pattern'), visible);
      if (!group || pattern === undefined) { unresolved(node); continue; }
      let auth = group.auth;
      // Follow only conventions applied to this endpoint, not calls inside its handler.
      let current = node;
      while (current.parent?.type === 'member_access_expression') {
        const outer = current.parent.parent;
        const chained = aspNetCall(outer);
        if (!outer || chained?.receiver.raw.id !== current.raw.id) break;
        if (['RequireAuthorization', 'AllowAnonymous'].includes(chained.name)) auth += ' ' + chained.name;
        current = outer;
      }
      add(method, join(group.prefix, pattern), call.member.childByFieldName('name') ?? node, auth);
    }
    active.delete(owner);
  };
  visit(root.raw.id, new Map());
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
      scanAspNetMinimalRoutes(parsed.root, add, unresolved);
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
