import type { Endpoint } from '@mantis/core';
import type { GoFile, GoFunc } from './types.js';

export type EndpointAuth = Endpoint['auth'];
export type MiddlewareEntry = Endpoint['middleware'][number];

export const NO_AUTH_DETAILS = 'no auth evidence found; A proxy or gateway may still protect it.';

export function createNoAuth(): EndpointAuth {
  return {
    type: 'unknown',
    details: NO_AUTH_DETAILS,
  };
}

export interface AuthDetectionResult {
  auth: EndpointAuth;
  middleware: MiddlewareEntry[];
}

export function isAuthIdentifier(name: string): boolean {
  return /\b(?:auth|authenticate|requireauth|authrequired|tokenauth|apikeyauth|jwt|jwtauth|basicauth|casbin)\b/i.test(name);
}

export function isAuthFunction(fn: GoFunc): boolean {
  if (isAuthIdentifier(fn.name)) return true;
  const body = fn.bodyText;
  // Checks Authorization header and aborts with 401 or 403
  const readsAuth = /Header(?:\.Get|\("Authorization"\)|\("Proxy-Authorization"\))/i.test(body);
  const abortsUnauthorized =
    /AbortWithStatus\s*\(\s*(?:401|403|http\.StatusUnauthorized)\s*\)/.test(body) ||
    /http\.Error\s*\([^,]+,[^,]+,\s*(?:401|403|http\.StatusUnauthorized)\s*\)/.test(body) ||
    /JSON\s*\(\s*(?:401|403|http\.StatusUnauthorized)/.test(body);
  return readsAuth && abortsUnauthorized;
}

export function classifyAuth(name: string, filePath: string, line: number, signal = 'middleware:auth-wrapper'): EndpointAuth {
  const lower = name.toLowerCase();
  if (lower.includes('jwt')) {
    return {
      type: 'bearer',
      details: 'auth middleware wrapper detected',
      evidence: {
        filePath,
        line,
        signal,
      },
    };
  }
  if (lower.includes('basic')) {
    return {
      type: 'custom',
      details: 'basic auth middleware detected',
      evidence: {
        filePath,
        line,
        signal,
      },
    };
  }
  return {
    type: 'custom',
    details: 'auth middleware wrapper detected',
    evidence: {
      filePath,
      line,
      signal,
    },
  };
}

export function extractMiddlewareFromWrapper(
  wrapperExpr: string,
  filePath: string,
  line: number,
  allFiles: GoFile[] = [],
): AuthDetectionResult {
  const middleware: MiddlewareEntry[] = [];
  let auth: EndpointAuth = createNoAuth();

  // Handle patterns:
  // auth(http.HandlerFunc(handler))
  // logging(auth(h))
  // chain(h, m1, m2)
  const matches = [...wrapperExpr.matchAll(/\b([A-Za-z_]\w*)\s*\(/g)];
  for (const m of matches) {
    const fnName = m[1]!;
    if (['http', 'HandlerFunc', 'Handler', 'makeHandler', 'func'].includes(fnName)) continue;

    // Check if this is an auth function or known auth middleware
    let isAuth = isAuthIdentifier(fnName);
    if (!isAuth) {
      for (const f of allFiles) {
        if (f.functions.has(fnName)) {
          isAuth = isAuthFunction(f.functions.get(fnName)!);
          if (isAuth) break;
        }
      }
    }

    middleware.push({
      name: fnName,
      provenance: {
        kind: 'literal',
        filePath,
        line,
        column: 0,
      },
    });

    if (isAuth && auth.type === 'unknown') {
      auth = classifyAuth(fnName, filePath, line, 'middleware:auth-wrapper');
    }
  }

  return { auth, middleware };
}

export function resolveMiddlewareChain(
  middlewareNames: string[],
  filePath: string,
  line: number,
  allFiles: GoFile[] = [],
): AuthDetectionResult {
  const middleware: MiddlewareEntry[] = [];
  let auth: EndpointAuth = createNoAuth();

  for (const rawName of middlewareNames) {
    const cleanName = rawName.trim().replace(/^\*|^&/, '');
    const id = cleanName.split('.').pop()!;
    if (!id) continue;

    let isAuth = isAuthIdentifier(id) || isAuthIdentifier(cleanName);
    if (!isAuth) {
      for (const f of allFiles) {
        if (f.functions.has(id)) {
          isAuth = isAuthFunction(f.functions.get(id)!);
          if (isAuth) break;
        }
      }
    }

    middleware.push({
      name: id,
      provenance: {
        kind: 'literal',
        filePath,
        line,
        column: 0,
      },
    });

    if (isAuth && auth.type === 'unknown') {
      auth = classifyAuth(id, filePath, line, 'middleware:auth');
    }
  }

  return { auth, middleware };
}
