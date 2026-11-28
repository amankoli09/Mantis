import type { Endpoint } from '@mantis/core';
import type { PythonDecorator, PythonParsedFile } from './python-parser.js';

export type EndpointAuth = Endpoint['auth'];

export interface BeforeRequestHook {
  receiver: string; // 'app' or bp name
  isAppWide: boolean;
  filePath: string;
  line: number;
  abortsWithAuthError: boolean;
  exemptEndpoints: Set<string>;
  exemptPaths: Set<string>;
}

export function extractHooks(files: PythonParsedFile[]): BeforeRequestHook[] {
  const hooks: BeforeRequestHook[] = [];

  for (const f of files) {
    for (const fn of f.functions.values()) {
      for (const dec of fn.decorators) {
        if (dec.method === 'before_request' || dec.method === 'before_app_request') {
          const isAppWide = dec.method === 'before_app_request' || dec.receiver === 'app';
          const abortsWithAuthError = /(?:abort\(\s*(?:401|403)\s*\)|,\s*(?:401|403)\b)/.test(fn.body);

          const exemptEndpoints = new Set<string>();
          const exemptPaths = new Set<string>();

          // Check for exemptions e.g. if request.endpoint == 'login' or if request.path in ['/public', '/login']
          const endpointMatches = fn.body.matchAll(/request\.endpoint\s*(?:==|\bin\b)\s*(?:['"]([A-Za-z0-9_.]+)['"]|\[([^\]]*)\])/g);
          for (const m of endpointMatches) {
            if (m[1]) exemptEndpoints.add(m[1]);
            if (m[2]) {
              const items = m[2].matchAll(/['"]([A-Za-z0-9_.]+)['"]/g);
              for (const it of items) exemptEndpoints.add(it[1]!);
            }
          }

          const pathMatches = fn.body.matchAll(/request\.path\s*(?:==|\bin\b)\s*(?:['"]([^'"]+)['"]|\[([^\]]*)\])/g);
          for (const m of pathMatches) {
            if (m[1]) exemptPaths.add(m[1]);
            if (m[2]) {
              const items = m[2].matchAll(/['"]([^'"]+)['"]/g);
              for (const it of items) exemptPaths.add(it[1]!);
            }
          }

          hooks.push({
            receiver: dec.receiver,
            isAppWide,
            filePath: f.filePath,
            line: dec.line,
            abortsWithAuthError,
            exemptEndpoints,
            exemptPaths,
          });
        }
      }
    }
  }

  return hooks;
}

export function resolveRouteAuth(options: {
  routeLine: number;
  decorators: PythonDecorator[];
  functionBody?: string;
  filePath: string;
  endpointName?: string;
  routePath: string;
  receiver: string;
  classDecorators?: string[];
  hooks: BeforeRequestHook[];
}): EndpointAuth {
  const { routeLine, decorators, functionBody = '', filePath, endpointName, routePath, receiver, classDecorators = [], hooks } = options;

  // 1. Separate decorators ABOVE route decorator vs BELOW route decorator
  // In Flask: decorator above @app.route is NOT applied to the registered endpoint.
  const appliedDecorators: PythonDecorator[] = [];
  const ignoredDecorators: PythonDecorator[] = [];

  for (const dec of decorators) {
    const isRouteDecorator = ['route', 'get', 'post', 'put', 'delete', 'patch', 'options', 'head'].includes(dec.method);
    if (isRouteDecorator) continue;

    if (dec.line < routeLine) {
      ignoredDecorators.push(dec);
    } else {
      appliedDecorators.push(dec);
    }
  }

  // 2. Check applied decorators
  for (const dec of appliedDecorators) {
    const fullName = dec.receiver ? `${dec.receiver}.${dec.method}` : dec.method;

    // Flask-Login
    if (fullName === 'login_required' || dec.method === 'login_required') {
      if (dec.receiver === 'auth') {
        // Flask-HTTPAuth
        const role = dec.rawArgs.match(/role\s*=\s*['"]([^'"]+)['"]/)?.[1];
        return {
          type: 'bearer',
          details: role ? `Flask-HTTPAuth login_required (role=${role})` : 'Flask-HTTPAuth login_required',
          evidence: { filePath, line: dec.line, signal: 'route decorator' },
        };
      }
      return {
        type: 'cookie',
        details: 'Flask-Login @login_required',
        evidence: { filePath, line: dec.line, signal: 'route decorator' },
      };
    }

    // Flask-JWT-Extended
    if (dec.method === 'jwt_required') {
      const isOptional = /optional\s*=\s*True/i.test(dec.rawArgs);
      if (isOptional) {
        return {
          type: 'none',
          details: 'jwt_required(optional=True) does not enforce authentication. A proxy or gateway may still protect it.',
          evidence: { filePath, line: dec.line, signal: 'route decorator (optional=True)' },
        };
      }
      return {
        type: 'bearer',
        details: 'Flask-JWT-Extended @jwt_required',
        evidence: { filePath, line: dec.line, signal: 'route decorator' },
      };
    }

    // Flask-Security
    if (['roles_required', 'auth_required', 'token_required', 'require_auth'].includes(dec.method)) {
      return {
        type: 'bearer',
        details: `@${fullName}`,
        evidence: { filePath, line: dec.line, signal: 'route decorator' },
      };
    }
  }

  // 3. Check class-level decorators (e.g. decorators = [login_required])
  for (const decName of classDecorators) {
    if (decName === 'login_required') {
      return {
        type: 'cookie',
        details: 'Class MethodView decorators = [login_required]',
        evidence: { filePath, line: routeLine, signal: 'class decorators attribute' },
      };
    }
    if (decName.includes('jwt') || decName.includes('token') || decName.includes('auth')) {
      return {
        type: 'bearer',
        details: `Class MethodView decorators = [${decName}]`,
        evidence: { filePath, line: routeLine, signal: 'class decorators attribute' },
      };
    }
  }

  // 4. Custom decorator evidence or function body check (e.g. token_required checking Authorization header and returning 401)
  if (/request\.headers(?:\.get|\[)[\s\S]{0,80}Authorization[\s\S]{0,160}(?:abort\(401|,\s*401)/.test(functionBody)) {
    return {
      type: 'bearer',
      details: 'Custom token check with Authorization header and 401 response',
      evidence: { filePath, line: routeLine, signal: 'Authorization + 401' },
    };
  }

  // 5. Check before_request hooks
  for (const hook of hooks) {
    if (!hook.abortsWithAuthError) continue;

    // Check exemption
    if (endpointName && hook.exemptEndpoints.has(endpointName)) continue;
    if (hook.exemptPaths.has(routePath)) continue;

    // Check scope: app-wide or blueprint-specific
    if (hook.isAppWide || hook.receiver === receiver) {
      return {
        type: 'custom',
        details: `${hook.receiver} before_request hook returns 401/403`,
        evidence: { filePath: hook.filePath, line: hook.line, signal: 'hook returns 401/403' },
      };
    }
  }

  // 6. Check if there was an ignored decorator placed ABOVE the route
  const ignoredAuth = ignoredDecorators.find((d) =>
    ['login_required', 'jwt_required', 'token_required', 'roles_required', 'auth_required'].includes(d.method)
  );
  if (ignoredAuth) {
    return {
      type: 'none',
      details: `decorator @${ignoredAuth.method} placed above route: not applied. A proxy or gateway may still protect it.`,
      evidence: { filePath, line: ignoredAuth.line, signal: 'decorator above route: not applied' },
    };
  }

  // 7. Default no auth
  return {
    type: 'none',
    details: 'no auth evidence found. A proxy or gateway may still protect it.',
  };
}
