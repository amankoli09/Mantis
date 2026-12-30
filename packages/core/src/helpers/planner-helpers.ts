import type { Endpoint } from '../schema/endpoint.js';
import type { RunnerConfig, SkipReason, AllowedEffect } from '../schema/runner.js';

/**
 * Checks whether a pattern (e.g. "GET /items", "/items*", "POST *") matches an endpoint ID or path.
 */
export function matchesSkipPattern(pattern: string, endpointId: string, endpointPath: string): boolean {
  if (pattern === endpointId || pattern === endpointPath) {
    return true;
  }

  // Support wildcard prefix matching, e.g. "/items*" or "GET /items*"
  if (pattern.endsWith('*')) {
    const prefix = pattern.slice(0, -1);
    if (endpointId.startsWith(prefix) || endpointPath.startsWith(prefix)) {
      return true;
    }
  }

  return false;
}

export interface ResolvedEndpointUrl {
  url: string;
  path: string;
  skip?: SkipReason;
}

export function resolveEndpointUrl(
  endpoint: Endpoint,
  config: RunnerConfig,
): ResolvedEndpointUrl {
  const normalizedBase = config.baseUrl.replace(/\/$/, '');

  // 1. Unknown effect check
  if (endpoint.effect === 'unknown') {
    return {
      url: `${normalizedBase}${endpoint.path}`,
      path: endpoint.path,
      skip: {
        code: 'disallowed-effect-unknown',
        message: `Endpoint "${endpoint.id}" has unknown mutation effect and cannot run safely`,
        endpointId: endpoint.id,
      },
    };
  }

  // 2. Uncertain route check
  if (endpoint.confidence === 'uncertain') {
    return {
      url: `${normalizedBase}${endpoint.path}`,
      path: endpoint.path,
      skip: {
        code: 'uncertain-endpoint',
        message: `Endpoint "${endpoint.id}" has uncertain route definition`,
        endpointId: endpoint.id,
      },
    };
  }

  // 3. Explicit skip list
  const matchedPattern = config.skip?.find(pattern =>
    matchesSkipPattern(pattern, endpoint.id, endpoint.path)
  );

  if (matchedPattern !== undefined) {
    return {
      url: `${normalizedBase}${endpoint.path}`,
      path: endpoint.path,
      skip: {
        code: 'explicitly-skipped',
        message: matchedPattern === endpoint.id
          ? `Endpoint "${endpoint.id}" is explicitly listed in skip list`
          : `Endpoint "${endpoint.id}" matches skip pattern "${matchedPattern}".`,
        endpointId: endpoint.id,
      },
    };
  }

  // 4. Allowed effects check
  if (config.allowedEffects && !config.allowedEffects.includes(endpoint.effect as AllowedEffect)) {
    return {
      url: `${normalizedBase}${endpoint.path}`,
      path: endpoint.path,
      skip: {
        code: 'effect-not-allowed',
        message: `Endpoint effect "${endpoint.effect}" is not allowed by configuration`,
        endpointId: endpoint.id,
      },
    };
  }

  // 5. Path param resolution
  const pathParams = endpoint.params.filter((p) => p.in === 'path');
  let resolvedPath = endpoint.path;

  for (const p of [...pathParams].sort((a, b) => b.name.length - a.name.length)) {
    const sample = config.pathParamSamples?.[p.name];
    if (sample === undefined || sample === null) {
      return {
        url: `${normalizedBase}${endpoint.path}`,
        path: endpoint.path,
        skip: {
          code: 'no-sample-for-path-param',
          message: `No sample value provided for path parameter ":${p.name}" on "${endpoint.id}"`,
          endpointId: endpoint.id,
          paramName: p.name,
        },
      };
    }
    if ((p.catchAll ? String(sample).split('/') : [String(sample)]).some(segment => segment === '.' || segment === '..') || (p.catchAll && !String(sample))) {
      return { url: `${normalizedBase}${endpoint.path}`, path: endpoint.path,
        skip: { code: 'no-sample-for-path-param', message: `Unsafe path sample for ${p.name}`, endpointId: endpoint.id, paramName: p.name } };
    }
    const encoded = p.catchAll ? String(sample).split('/').map(encodeURIComponent).join('/') : encodeURIComponent(String(sample));
    resolvedPath = resolvedPath.split(`:${p.name}${p.catchAll ? '*' : ''}`).join(encoded);
  }

  const cleanPath = resolvedPath.startsWith('/') ? resolvedPath : `/${resolvedPath}`;
  return {
    url: `${normalizedBase}${cleanPath}`,
    path: cleanPath,
  };
}
