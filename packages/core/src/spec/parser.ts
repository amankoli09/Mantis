import yaml from 'yaml';
import type { ParsedSpec, ParsedSpecEndpoint, ParsedSpecParameter } from './types.js';

/**
 * Normalizes an OpenAPI path segment template into a canonical path:
 *   /users/{id} -> /users/:id
 *   /users/{id}/profile -> /users/:id/profile
 */
export function canonicalizePath(p: string): string {
  const normalized = p.replace(/\{([a-zA-Z0-9_]+)\}/g, ':$1');
  const trimmed = normalized.replace(/\/+$/, '');
  return trimmed || '/';
}

/**
 * Extracts pathname from a server URL.
 *   http://localhost:3000/api/v1 -> /api/v1
 *   /api                         -> /api
 *   http://localhost:3000        -> ''
 */
export function extractServerBasePath(serverUrl: string): string {
  try {
    if (serverUrl.startsWith('http://') || serverUrl.startsWith('https://')) {
      const parsed = new URL(serverUrl);
      const pathname = parsed.pathname.replace(/\/+$/, '');
      return pathname === '/' ? '' : pathname;
    }
  } catch {
    // String fallback
  }

  const clean = serverUrl.replace(/\/+$/, '');
  return clean === '/' ? '' : clean;
}

/**
 * Parses an OpenAPI 3.x document from JSON or YAML string.
 */
export function parseOpenApiSpec(content: string, filePath: string = 'openapi.yaml'): ParsedSpec {
  let doc: Record<string, unknown>;

  try {
    doc = JSON.parse(content) as Record<string, unknown>;
  } catch {
    try {
      doc = yaml.parse(content) as Record<string, unknown>;
    } catch (yamlErr) {
      throw new Error(`Failed to parse OpenAPI document from ${filePath}: ${(yamlErr as Error).message}`);
    }
  }

  if (!doc || typeof doc !== 'object') {
    throw new Error(`Invalid OpenAPI document in ${filePath}: root must be an object`);
  }

  const info = (doc.info as Record<string, unknown>) || {};
  const title = typeof info.title === 'string' ? info.title : undefined;
  const version = typeof info.version === 'string' ? info.version : undefined;

  // Servers and base paths
  const serversRaw = Array.isArray(doc.servers) ? doc.servers : [];
  const serverUrls: string[] = [];
  const serverBasePaths: string[] = [];

  for (const s of serversRaw) {
    if (s && typeof s === 'object' && typeof (s as { url?: unknown }).url === 'string') {
      const u = (s as { url: string }).url.trim();
      serverUrls.push(u);
      const bp = extractServerBasePath(u);
      if (bp && !serverBasePaths.includes(bp)) {
        serverBasePaths.push(bp);
      }
    }
  }

  const rootSecurity = Array.isArray(doc.security)
    ? (doc.security as Array<Record<string, string[]>>)
    : [];

  const rawPaths = (doc.paths as Record<string, unknown>) || {};
  const endpoints: ParsedSpecEndpoint[] = [];

  // Split lines to estimate line numbers for paths
  const lines = content.split('\n');
  function findLineForPath(pathStr: string): number {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i]!.includes(pathStr)) {
        return i + 1;
      }
    }
    return 1;
  }

  const httpMethods = ['get', 'post', 'put', 'delete', 'patch', 'options', 'head'];

  for (const [pathKey, pathObj] of Object.entries(rawPaths)) {
    if (!pathObj || typeof pathObj !== 'object') continue;

    const pathLevelParams = Array.isArray((pathObj as { parameters?: unknown }).parameters)
      ? ((pathObj as { parameters: unknown[] }).parameters as Array<Record<string, unknown>>)
      : [];

    const pathLine = findLineForPath(pathKey);

    for (const method of httpMethods) {
      const op = (pathObj as Record<string, unknown>)[method];
      if (!op || typeof op !== 'object') continue;

      const opRecord = op as Record<string, unknown>;
      const opLevelParams = Array.isArray(opRecord.parameters)
        ? (opRecord.parameters as Array<Record<string, unknown>>)
        : [];

      // Combine parameters (operation level overrides path level by name + in)
      const paramMap = new Map<string, ParsedSpecParameter>();

      for (const p of [...pathLevelParams, ...opLevelParams]) {
        if (!p || typeof p.name !== 'string' || typeof p.in !== 'string') continue;
        const key = `${p.in}:${p.name}`;
        const schema = (p.schema as Record<string, unknown>) || {};
        paramMap.set(key, {
          name: p.name,
          in: p.in as ParsedSpecParameter['in'],
          required: p.required === true || p.in === 'path',
          type: typeof schema.type === 'string' ? schema.type : undefined,
          description: typeof p.description === 'string' ? p.description : undefined,
        });
      }

      // RequestBody schema properties
      const requestBodyProperties: string[] = [];
      const reqBody = opRecord.requestBody as Record<string, unknown> | undefined;
      if (reqBody && typeof reqBody === 'object') {
        const contentObj = reqBody.content as Record<string, unknown> | undefined;
        if (contentObj && typeof contentObj === 'object') {
          const jsonMediaType = (contentObj['application/json'] ||
            contentObj['*/*']) as Record<string, unknown> | undefined;
          if (jsonMediaType && typeof jsonMediaType === 'object') {
            const bodySchema = jsonMediaType.schema as Record<string, unknown> | undefined;
            if (bodySchema && typeof bodySchema.properties === 'object' && bodySchema.properties) {
              requestBodyProperties.push(...Object.keys(bodySchema.properties));
            }
          }
        }
      }

      // Security
      let security: Array<Record<string, string[]>> | undefined;
      if (Array.isArray(opRecord.security)) {
        security = opRecord.security as Array<Record<string, string[]>>;
      } else if (rootSecurity.length > 0) {
        security = rootSecurity;
      }

      endpoints.push({
        method: method.toUpperCase(),
        path: pathKey,
        summary: typeof opRecord.summary === 'string' ? opRecord.summary : undefined,
        description: typeof opRecord.description === 'string' ? opRecord.description : undefined,
        parameters: Array.from(paramMap.values()),
        requestBodyProperties: requestBodyProperties.length > 0 ? requestBodyProperties : undefined,
        security,
        line: pathLine,
      });
    }
  }

  return {
    title,
    version,
    servers: serverUrls,
    serverBasePaths,
    endpoints,
  };
}
