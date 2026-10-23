import crypto from 'node:crypto';
import type { ApiModel } from '../schema/model.js';
import type { Endpoint } from '../schema/endpoint.js';
import { getEndpointPrefix, type PostmanExportOptions } from './types.js';

export interface PostmanHeader {
  key: string;
  value: string;
  type?: string;
  disabled?: boolean;
  description?: string;
}

export interface PostmanQueryParam {
  key: string;
  value: string;
  disabled?: boolean;
  description?: string;
}

export interface PostmanUrlVariable {
  key: string;
  value: string;
  description?: string;
}

export interface PostmanUrl {
  raw: string;
  host: string[];
  path: string[];
  query?: PostmanQueryParam[];
  variable?: PostmanUrlVariable[];
}

export interface PostmanRequestBody {
  mode: 'raw' | 'urlencoded' | 'formdata';
  raw?: string;
  urlencoded?: Array<{ key: string; value: string; disabled?: boolean; description?: string }>;
  options?: {
    raw?: {
      language: string;
    };
  };
}

export interface PostmanRequest {
  method: string;
  header: PostmanHeader[];
  body?: PostmanRequestBody;
  url: PostmanUrl;
  description?: string;
}

export interface PostmanItem {
  name: string;
  description?: string;
  request?: PostmanRequest;
  response?: unknown[];
  item?: PostmanItem[];
}

export interface PostmanVariable {
  key: string;
  value: string;
  type: string;
}

export interface PostmanCollectionDocument {
  info: {
    _postman_id: string;
    name: string;
    description?: string;
    schema: string;
  };
  variable: PostmanVariable[];
  item: PostmanItem[];
}

function deterministicUuid(seed: string): string {
  const hash = crypto.createHash('sha256').update(seed).digest('hex');
  const p1 = hash.slice(0, 8);
  const p2 = hash.slice(8, 12);
  const p3 = '4' + hash.slice(13, 16);
  const p4 = ((parseInt(hash.slice(16, 18), 16) & 0x3f) | 0x80).toString(16) + hash.slice(18, 20);
  const p5 = hash.slice(20, 32);
  return `${p1}-${p2}-${p3}-${p4}-${p5}`;
}

/**
 * Transforms an ApiModel endpoint into a Postman Collection Item.
 */
function createPostmanRequestItem(
  endpoint: Endpoint
): PostmanItem {
  const isUncertain = endpoint.confidence === 'uncertain';
  const name = isUncertain
    ? `[UNCERTAIN] ${endpoint.method} ${endpoint.path}`
    : `${endpoint.method} ${endpoint.path}`;

  const cleanPath = endpoint.path.replace(/\/+$/, '') || '/';
  const pathSegments = cleanPath === '/' ? [] : cleanPath.split('/').filter(Boolean);

  // 1. Path parameters (:id)
  const pathVariables: PostmanUrlVariable[] = [];
  const pathParams = endpoint.params.filter((p) => p.in === 'path');
  for (const p of pathParams) {
    pathVariables.push({
      key: p.name,
      value: '',
      description: p.description ?? `Path parameter ${p.name}`,
    });
  }

  // Also catch any :param segments in the path that might not be in endpoint.params
  for (const seg of pathSegments) {
    if (seg.startsWith(':')) {
      const paramName = seg.slice(1);
      if (!pathVariables.some((v) => v.key === paramName)) {
        pathVariables.push({
          key: paramName,
          value: '',
          description: `Path parameter ${paramName}`,
        });
      }
    }
  }

  // 2. Query parameters (disabled by default placeholders)
  const queryParams: PostmanQueryParam[] = [];
  const queryParamsList = endpoint.params.filter((p) => p.in === 'query');
  for (const q of queryParamsList) {
    queryParams.push({
      key: q.name,
      value: '',
      disabled: true,
      description: q.description ?? `Query parameter ${q.name} (inferred)`,
    });
  }
  queryParams.sort((a, b) => a.key.localeCompare(b.key));

  // 3. Headers (Content-Type & Auth placeholder)
  const headers: PostmanHeader[] = [];

  const bodyParams = endpoint.params.filter((p) => p.in === 'body');
  const hasJsonBody = endpoint.requestBody?.schema || bodyParams.length > 0;

  if (hasJsonBody) {
    headers.push({
      key: 'Content-Type',
      value: 'application/json',
    });
  }

  // Auth header placeholder (never real secret, disabled by default)
  headers.push({
    key: 'Authorization',
    value: 'Bearer {{authToken}}',
    type: 'text',
    disabled: true,
    description: 'Auth header placeholder (disabled by default)',
  });

  // 4. Request Body
  let body: PostmanRequestBody | undefined;
  if (hasJsonBody) {
    let rawContent = '{\n';
    if (bodyParams.length > 0) {
      const sortedBodyParams = [...bodyParams].sort((a, b) => a.name.localeCompare(b.name));
      const lines = sortedBodyParams.map((p) => `  "${p.name}": ""`);
      rawContent += lines.join(',\n') + '\n}';
    } else {
      rawContent += '}';
    }

    body = {
      mode: 'raw',
      raw: rawContent,
      options: {
        raw: {
          language: 'json',
        },
      },
    };
  }

  // 5. Description
  let description = '';
  if (isUncertain) {
    const reasonPart = endpoint.confidenceReason ? ` (Reason: ${endpoint.confidenceReason})` : '';
    description += `WARNING: Uncertain endpoint${reasonPart}\n`;
  }
  if (endpoint.provenance) {
    const colPart = typeof endpoint.provenance.column === 'number' ? `:${endpoint.provenance.column}` : '';
    description += `Source: ${endpoint.provenance.filePath}:${endpoint.provenance.line}${colPart}\n`;
  }
  description += `Effect: ${endpoint.effect}\nConfidence: ${endpoint.confidence}`;
  if (isUncertain && endpoint.path.includes('<')) {
    description += '\nPath contains dynamic runtime expression.';
  }

  const url: PostmanUrl = {
    raw: `{{baseUrl}}${endpoint.path}`,
    host: ['{{baseUrl}}'],
    path: pathSegments,
    ...(queryParams.length > 0 ? { query: queryParams } : {}),
    ...(pathVariables.length > 0 ? { variable: pathVariables } : {}),
  };

  const request: PostmanRequest = {
    method: endpoint.method,
    header: headers,
    ...(body ? { body } : {}),
    url,
    description,
  };

  return {
    name,
    request,
    response: [],
  };
}

/**
 * Exports an ApiModel into a Postman Collection v2.1 document.
 */
export function exportPostman(
  model: ApiModel,
  options: PostmanExportOptions = {}
): PostmanCollectionDocument {
  const collectionName = options.title ?? model.project?.name ?? 'Mantis Exported API';
  const collectionId = options.collectionId ?? deterministicUuid(collectionName);
  const baseUrl = options.baseUrl ?? 'http://localhost:3000';
  const authToken = options.authTokenPlaceholder ?? 'your-auth-token-here';

  // Deterministically sort endpoints
  const sortedEndpoints = [...model.endpoints].sort((a, b) => {
    const pathCmp = a.path.localeCompare(b.path);
    if (pathCmp !== 0) return pathCmp;
    return a.method.localeCompare(b.method);
  });

  const uncertainEndpoints = sortedEndpoints.filter((e) => e.confidence === 'uncertain');
  const confirmedCount = sortedEndpoints.length - uncertainEndpoints.length;

  // Group endpoints by mount prefix
  const groups = new Map<string, Endpoint[]>();
  for (const ep of sortedEndpoints) {
    const prefix = getEndpointPrefix(ep);
    if (!groups.has(prefix)) {
      groups.set(prefix, []);
    }
    groups.get(prefix)!.push(ep);
  }

  // Create folder items sorted by prefix
  const sortedPrefixes = Array.from(groups.keys()).sort();
  const folderItems: PostmanItem[] = [];

  for (const prefix of sortedPrefixes) {
    const endpointsInFolder = groups.get(prefix)!;
    const requestItems = endpointsInFolder.map((ep) => createPostmanRequestItem(ep));

    folderItems.push({
      name: prefix,
      description: `Endpoints mounted under ${prefix}`,
      item: requestItems,
    });
  }

  // Collection Description
  let description =
    options.description ??
    `Exported by Mantis from ${model.project?.framework ? model.project.framework.charAt(0).toUpperCase() + model.project.framework.slice(1) : 'Express'} backend.`;

  description += `\n\n### Endpoints Summary\n- Total: ${sortedEndpoints.length}\n- Confirmed: ${confirmedCount}\n- Uncertain: ${uncertainEndpoints.length}`;

  if (uncertainEndpoints.length > 0) {
    description += `\n\n### Uncertain Endpoints\n` +
      uncertainEndpoints
        .map(
          (u) =>
            `- \`${u.method} ${u.path}\` (Reason: ${u.confidenceReason ?? 'unknown'}, Source: ${u.provenance?.filePath}:${u.provenance?.line}${u.provenance?.column ? `:${u.provenance.column}` : ''})`
        )
        .join('\n');
  }

  return {
    info: {
      _postman_id: collectionId,
      name: collectionName,
      description,
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    variable: [
      {
        key: 'baseUrl',
        value: baseUrl,
        type: 'string',
      },
      {
        key: 'authToken',
        value: authToken,
        type: 'string',
      },
    ],
    item: folderItems,
  };
}
