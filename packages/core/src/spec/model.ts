import { LineCounter, isMap, isScalar, parseDocument } from 'yaml';
import { assertBoundedInput } from '../input-bounds.js';
import { validateModel, type ApiModel } from '../schema/model.js';
import type { Endpoint, HttpMethod } from '../schema/endpoint.js';
import { resolveSpecLocation } from './references.js';

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {};
const methods = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head']);

/** Convert a local OpenAPI document into a model without loading any external resource. */
export function openApiToModel(content: string, filePath: string, root: string, documents: Record<string, unknown> = {}): ApiModel {
  if (Buffer.byteLength(content) > 2_000_000) throw new Error('OpenAPI file exceeds the 2 MB limit');
  const lines = new LineCounter();
  const doc = parseDocument(content, { lineCounter: lines, uniqueKeys: true });
  if (doc.errors.length) throw new Error(`Invalid OpenAPI document: ${doc.errors[0]!.message}`);
  const raw: unknown = doc.toJS({ maxAliasCount: 0 });
  assertBoundedInput(raw);
  const document = record(raw);
  if (typeof document.openapi !== 'string' || !/^3\.(0|1)\.\d+$/.test(document.openapi)) {
    throw new Error('Expected an OpenAPI 3.0 or 3.1 document');
  }
  if (!document.paths || typeof document.paths !== 'object' || Array.isArray(document.paths)) {
    throw new Error('OpenAPI paths must be an object');
  }
  let visits = 0;
  function resolve(value: unknown, chain: string[] = [], depth = 0, currentFile = filePath): unknown {
    if (++visits > 100_000 || depth > 60) throw new Error('OpenAPI references exceed expansion limits');
    if (Array.isArray(value)) return value.map(item => resolve(item, chain, depth + 1, currentFile));
    if (!value || typeof value !== 'object') return value;
    const object = record(value);
    if (typeof object.$ref === 'string') {
      const ref = object.$ref;
      const [location, fragment = ''] = ref.split('#');
      const targetFile = resolveSpecLocation(location ?? '', currentFile);
      const identity = targetFile + '#' + fragment;
      if (chain.includes(identity)) return { $ref: ref };
      let target: unknown = targetFile === filePath ? document : documents[targetFile];
      if (target === undefined || (fragment && !fragment.startsWith('/'))) throw new Error(`Unresolved OpenAPI reference: ${ref}`);
      for (const segment of fragment ? fragment.slice(1).split('/') : []) {
        const key = decodeURIComponent(segment).replace(/~1/g, '/').replace(/~0/g, '~');
        if (!target || typeof target !== 'object' || !Object.hasOwn(target, key)) {
          throw new Error(`Unresolved OpenAPI reference: ${ref}`);
        }
        target = (target as RecordValue)[key];
      }
      return resolve(target, [...chain, identity], depth + 1, targetFile);
    }
    return Object.fromEntries(Object.entries(object).map(([key, item]) => [key, resolve(item, chain, depth + 1, currentFile)]));
  }
  function lineFor(route: string, method: string): number {
    const paths = doc.get('paths', true);
    if (!isMap(paths)) return 1;
    const item = paths.get(route, true);
    const operation = isMap(item) ? item.get(method, true) : item;
    const node = operation ?? (isScalar(item) ? item : undefined);
    return node && 'range' in node && node.range ? lines.linePos(node.range[0]).line : 1;
  }
  const endpoints: Endpoint[] = [];
  for (const [route, rawItem] of Object.entries(record(document.paths))) {
    if (!route.startsWith('/') || route.startsWith('//') || /[?#\\]/.test(route) || route.split('/').some(x => x === '..' || x === '.')) {
      throw new Error(`Invalid OpenAPI path: ${route}`);
    }
    const item = record(resolve(rawItem));
    for (const [method, rawOp] of Object.entries(item)) {
      if (!methods.has(method)) continue;
      if (!rawOp || typeof rawOp !== 'object' || Array.isArray(rawOp)) throw new Error(`Invalid operation: ${method} ${route}`);
      const op = record(rawOp);
      let path = route.replace(/\{([^{}]+)\}/g, ':$1');
      if (/[{}]/.test(path)) throw new Error(`Invalid path template: ${route}`);
      const provenance = { kind: 'declared' as const, filePath, line: lineFor(route, method) };
      const params = new Map<string, Endpoint['params'][number]>();
      for (const rawParam of [...(Array.isArray(item.parameters) ? item.parameters : []), ...(Array.isArray(op.parameters) ? op.parameters : [])]) {
        const p = record(rawParam);
        if (typeof p.name !== 'string' || !['path', 'query', 'header', 'cookie'].includes(String(p.in))) throw new Error(`Invalid parameter on ${method} ${route}`);
        const schema = record(p.schema);
        params.set(`${p.in}:${p.name}`, {
          name: p.name, in: p.in as 'path' | 'query' | 'header' | 'cookie', required: p.in === 'path' || p.required === true,
          ...(typeof schema.type === 'string' ? { type: schema.type } : {}),
          ...(p.in === 'path' && p['x-mantis-catch-all'] === true ? { catchAll: true } : {}), schema, provenance,
        });
      }
      for (const match of path.matchAll(/:([A-Za-z_][A-Za-z0-9_-]*)/g)) {
        if (!params.has(`path:${match[1]}`)) throw new Error(`Missing path parameter ${match[1]} on ${route}`);
      }
      path = route.replace(/\{([^{}]+)\}/g, (_, name: string) => ':' + name + (params.get('path:' + name)?.catchAll ? '*' : ''));
      const security = Array.isArray(op.security) ? op.security : Array.isArray(document.security) ? document.security : undefined;
      let auth: Endpoint['auth'] = { type: security ? 'none' : 'unknown' };
      if (security?.length && security.every(s => Object.keys(record(s)).length > 0)) {
        const name = Object.keys(record(security[0]))[0]!;
        const scheme = record(resolve(record(record(document.components).securitySchemes)[name]));
        auth = { type: scheme.type === 'apiKey' ? 'apiKey' : scheme.type === 'http' && String(scheme.scheme).toLowerCase() === 'bearer' ? 'bearer' : 'custom', details: `OpenAPI security: ${name}` };
      }
      const body = record(op.requestBody);
      const contentTypes = record(body.content);
      const contentType = Object.hasOwn(contentTypes, 'application/json') ? 'application/json' : Object.keys(contentTypes)[0];
      const mediaType = contentType?.split(';')[0]?.trim().toLowerCase();
      if (contentType && mediaType && !/^application\/(?:[\w.+-]+\+)?json$/i.test(mediaType) &&
          !['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain', 'application/octet-stream', 'application/xml', 'text/xml'].includes(mediaType)) {
        throw new Error(`Unsupported request media type ${contentType} on ${method} ${route}`);
      }
      const bodySchema = contentType ? record(record(contentTypes[contentType]).schema) : undefined;
      const responses: Endpoint['responses'] = [];
      for (const [status, rawResponse] of Object.entries(record(op.responses))) {
        if (!/^[1-5]\d\d$/.test(status)) continue;
        const response = record(rawResponse);
        const media = record(response.content);
        const type = Object.keys(media)[0];
        responses.push({ statusCode: Number(status), description: typeof response.description === 'string' ? response.description : undefined,
          ...(type ? { contentType: type, schema: record(record(media[type]).schema) } : {}) });
      }
      endpoints.push({
        id: `${method.toUpperCase()} ${path}`, method: method.toUpperCase() as HttpMethod, path,
        description: typeof op.description === 'string' ? op.description : typeof op.summary === 'string' ? op.summary : undefined,
        auth, effect: method === 'delete' ? 'destructive' : ['get', 'head', 'options'].includes(method) ? 'read' : 'write',
        params: [...params.values()], responses, middleware: [], provenance, confidence: 'confirmed',
        ...(contentType ? { requestBody: { contentType, schema: bodySchema, required: body.required === true, provenance } } : {}),
      });
    }
  }
  const result = validateModel({ modelVersion: '1.2.0', project: { name: String(record(document.info).title ?? 'OpenAPI'), framework: 'openapi', language: 'unknown', root }, endpoints, diagnostics: [] });
  if (!result.success) throw new Error(`Invalid OpenAPI model: ${result.errors.map(e => `${e.path}: ${e.message}`).join('; ')}`);
  return result.data;
}
