import type { ApiModel } from '../schema/model.js';
import type { OpenApiExportOptions } from './types.js';

export { OpenApiExportOptions };

export interface OpenApiOperation {
  operationId?: string;
  summary?: string;
  description?: string;
  deprecated?: boolean;
  parameters?: Array<{
    name: string;
    in: string;
    required: boolean;
    schema: Record<string, unknown>;
    description?: string;
  }>;
  requestBody?: {
    required: boolean;
    content: Record<string, { schema: Record<string, unknown> }>;
  };
  responses: Record<string, { description: string }>;
  security?: Array<Record<string, string[]>>;
  'x-mantis-confidence'?: string;
  'x-mantis-confidence-reason'?: string;
  'x-mantis-source'?: {
    filePath: string;
    line: number;
    column?: number;
  };
  [key: `x-${string}`]: unknown;
}

export interface OpenApiDocument {
  openapi: string;
  info: {
    title: string;
    version: string;
    description?: string;
  };
  servers?: Array<{ url: string; description?: string }>;
  paths: Record<string, Record<string, OpenApiOperation>>;
  components?: {
    securitySchemes?: Record<string, Record<string, unknown>>;
    schemas?: Record<string, Record<string, unknown>>;
  };
}

/**
 * Converts Express-style colon path segments (:param) and dynamic expressions into OpenAPI curly bracket format ({param}).
 */
export function expressPathToOpenApiPath(expressPath: string): string {
  return expressPath
    .replace(/:([a-zA-Z0-9_]+)\*/g, '{$1}')
    .replace(/:([a-zA-Z0-9_]+)/g, '{$1}')
    .replace(/<[^>]+>/g, '{dynamicSegment}');
}

/**
 * Generates a clean operation ID from an HTTP method and path.
 */
function generateOperationId(method: string, path: string): string {
  const cleanPath = path
    .replace(/[{}:]/g, '')
    .split('/')
    .filter(Boolean)
    .map((seg, idx) => (idx === 0 ? seg : seg.charAt(0).toUpperCase() + seg.slice(1)))
    .join('');
  return `${method.toLowerCase()}${cleanPath ? cleanPath.charAt(0).toUpperCase() + cleanPath.slice(1) : 'Root'}`;
}

/**
 * Exports an ApiModel into an OpenAPI 3.0.3 specification object.
 */
export function exportOpenApi(
  model: ApiModel,
  options: OpenApiExportOptions = {}
): OpenApiDocument {
  const rawPaths: Record<string, Record<string, OpenApiOperation>> = {};
  const usedSecuritySchemes = new Set<string>();

  // Deterministically sort endpoints by path then method
  const sortedEndpoints = [...model.endpoints].sort((a, b) => {
    const pathCmp = a.path.localeCompare(b.path);
    if (pathCmp !== 0) return pathCmp;
    return a.method.localeCompare(b.method);
  });

  const uncertainEndpoints = sortedEndpoints.filter((e) => e.confidence === 'uncertain');

  for (const endpoint of sortedEndpoints) {
    const openApiPath = expressPathToOpenApiPath(endpoint.path);
    if (!rawPaths[openApiPath]) {
      rawPaths[openApiPath] = {};
    }

    const methodLower = endpoint.method.toLowerCase();
    const parameters: Array<{
      name: string;
      in: string;
      required: boolean;
      schema: Record<string, unknown>;
      description?: string;
    }> = [];

    // 1. Map parameters
    for (const param of endpoint.params) {
      if (param.in === 'path') {
        parameters.push({
          ...(param.catchAll ? { 'x-mantis-catch-all': true } : {}),
          name: param.name,
          in: 'path',
          required: true,
          description: param.description ?? `Path parameter ${param.name}`,
          schema: param.schema ?? {
            type: param.type && param.type !== 'unknown' ? param.type : 'string',
          },
        });
      } else if (param.in === 'query') {
        parameters.push({
          name: param.name,
          in: 'query',
          required: param.required === true,
          description: param.description ?? `Query parameter ${param.name}`,
          schema: param.schema ?? {
            type: param.type && param.type !== 'unknown' ? param.type : 'string',
          },
        });
      } else if (param.in === 'header') {
        parameters.push({
          name: param.name,
          in: 'header',
          required: param.required === true,
          description: param.description ?? `Header ${param.name}`,
          schema: { type: 'string' },
        });
      }
    }

    // 1b. Check if openApiPath contains {dynamicSegment} not declared in parameters
    const templateMatches = openApiPath.match(/\{([a-zA-Z0-9_]+)\}/g) || [];
    for (const match of templateMatches) {
      const varName = match.slice(1, -1);
      if (!parameters.some((p) => p.name === varName && p.in === 'path')) {
        const dynamicExpr = endpoint.path.match(/<([^>]+)>/)?.[0] ?? varName;
        parameters.push({
          name: varName,
          in: 'path',
          required: true,
          description: `Dynamic runtime path segment: ${dynamicExpr}`,
          schema: { type: 'string' },
        });
      }
    }

    // 2. Map request body
    let requestBody: OpenApiOperation['requestBody'] | undefined;
    if (endpoint.requestBody?.schema) {
      requestBody = {
        required: endpoint.requestBody.required ?? true,
        content: {
          'application/json': {
            schema: endpoint.requestBody.schema,
          },
        },
      };
    } else {
      const bodyParams = endpoint.params.filter((p) => p.in === 'body');
      if (bodyParams.length > 0) {
        const properties: Record<string, unknown> = {};
        const requiredFields: string[] = [];

        for (const bp of bodyParams) {
          properties[bp.name] = bp.schema ?? {
            type: bp.type && bp.type !== 'unknown' ? bp.type : 'string',
            ...(bp.description ? { description: bp.description } : {}),
          };
          if (bp.required === true) {
            requiredFields.push(bp.name);
          }
        }

        requestBody = {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties,
                ...(requiredFields.length > 0 ? { required: requiredFields } : {}),
              },
            },
          },
        };
      }
    }

    // 3. Map security only where positive auth evidence exists
    const security: Array<Record<string, string[]>> = [];
    if (endpoint.auth.type === 'bearer') {
      security.push({ bearerAuth: [] });
      usedSecuritySchemes.add('bearerAuth');
    } else if (endpoint.auth.type === 'cookie') {
      security.push({ cookieAuth: [] });
      usedSecuritySchemes.add('cookieAuth');
    } else if (endpoint.auth.type === 'apiKey') {
      security.push({ apiKeyAuth: [] });
      usedSecuritySchemes.add('apiKeyAuth');
    }

    // 4. Default responses
    const responses: Record<string, { description: string }> = {
      '200': {
        description:
          endpoint.effect === 'destructive'
            ? 'Resource deleted successfully'
            : endpoint.method === 'POST'
              ? 'Resource created successfully'
              : 'Successful operation',
      },
    };

    if (endpoint.auth.type !== 'none' && endpoint.auth.type !== 'unknown') {
      responses['401'] = { description: 'Unauthorized — missing or invalid credentials' };
    }
    if (endpoint.params.length > 0 || endpoint.requestBody) {
      responses['400'] = { description: 'Bad Request — validation or parameter constraint violation' };
    }

    const isUncertain = endpoint.confidence === 'uncertain';
    const summary = isUncertain
      ? `[UNCERTAIN] ${endpoint.method} ${endpoint.path}`
      : `${endpoint.method} ${endpoint.path}`;

    let description: string;
    if (isUncertain) {
      const matchDynamic = endpoint.path.match(/<([^>]+)>/)?.[0];
      const reasonPart = endpoint.confidenceReason ? ` Reason: ${endpoint.confidenceReason}.` : '';
      const dynPart = matchDynamic
        ? `Route path contains dynamic runtime expression: ${matchDynamic}.`
        : 'Endpoint confidence could not be confirmed statically.';
      description = `WARNING: Uncertain endpoint. ${dynPart}${reasonPart}`;
    } else {
      description = `Inferred effect: ${endpoint.effect}. Confidence: ${endpoint.confidence}.`;
    }

    const operation: OpenApiOperation = {
      operationId: generateOperationId(endpoint.method, openApiPath),
      summary,
      description,
      ...(isUncertain ? { deprecated: true } : {}),
      ...(parameters.length > 0 ? { parameters } : {}),
      ...(requestBody ? { requestBody } : {}),
      responses,
      ...(security.length > 0 ? { security } : {}),
      'x-mantis-confidence': endpoint.confidence,
      ...(endpoint.confidenceReason ? { 'x-mantis-confidence-reason': endpoint.confidenceReason } : {}),
      ...(endpoint.provenance
        ? {
            'x-mantis-source': {
              filePath: endpoint.provenance.filePath,
              line: endpoint.provenance.line,
              ...(typeof endpoint.provenance.column === 'number'
                ? { column: endpoint.provenance.column }
                : {}),
            },
          }
        : {}),
    };

    rawPaths[openApiPath]![methodLower] = operation;
  }

  // 5. Components & Security Schemes
  const components: NonNullable<OpenApiDocument['components']> = {};
  if (usedSecuritySchemes.size > 0) {
    const securitySchemes: Record<string, Record<string, unknown>> = {};
    if (usedSecuritySchemes.has('bearerAuth')) {
      securitySchemes.bearerAuth = {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      };
    }
    if (usedSecuritySchemes.has('apiKeyAuth')) {
      securitySchemes.apiKeyAuth = {
        type: 'apiKey',
        in: 'header',
        name: 'X-API-Key',
      };
    }
    if (usedSecuritySchemes.has('cookieAuth')) {
      securitySchemes.cookieAuth = {
        type: 'apiKey',
        in: 'cookie',
        name: 'sessionId',
      };
    }
    components.securitySchemes = securitySchemes;
  }

  // Deterministically sort paths and their operations
  const methodOrder = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'];
  const sortedPaths: Record<string, Record<string, OpenApiOperation>> = {};
  for (const pathKey of Object.keys(rawPaths).sort()) {
    sortedPaths[pathKey] = {};
    const ops = rawPaths[pathKey]!;
    for (const m of methodOrder) {
      if (ops[m]) {
        sortedPaths[pathKey]![m] = ops[m]!;
      }
    }
    // Include any other methods if present
    for (const m of Object.keys(ops).sort()) {
      if (!methodOrder.includes(m) && ops[m]) {
        sortedPaths[pathKey]![m] = ops[m]!;
      }
    }
  }

  const frameworkName = model.project?.framework
    ? model.project.framework.charAt(0).toUpperCase() + model.project.framework.slice(1)
    : 'Express';
  let docDescription =
    options.description ??
    `OpenAPI 3.0 specification statically generated by Mantis from ${frameworkName} backend.`;

  if (uncertainEndpoints.length > 0) {
    docDescription += `\n\n### Uncertain Endpoints (${uncertainEndpoints.length})\n` +
      uncertainEndpoints
        .map(
          (u) =>
            `- \`${u.method} ${u.path}\` (Reason: ${u.confidenceReason ?? 'unknown'}, Source: ${u.provenance?.filePath}:${u.provenance?.line}${u.provenance?.column ? `:${u.provenance.column}` : ''})`
        )
        .join('\n');
  }

  return {
    openapi: '3.0.3',
    info: {
      title: options.title ?? model.project?.name ?? 'Mantis Exported API',
      version: options.version ?? '1.0.0',
      description: docDescription,
    },
    ...(options.servers && options.servers.length > 0 ? { servers: options.servers } : {}),
    paths: sortedPaths,
    ...(Object.keys(components).length > 0 ? { components } : {}),
  };
}
