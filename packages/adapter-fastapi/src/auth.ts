import type { AuthDefinition, AuthType } from '@mantis/core';
import type { PythonFunction, PythonParsedFile } from './python-parser.js';
import { extractKwarg, extractLiteralString } from './python-parser.js';

export interface SecuritySchemeInfo {
  name: string;
  schemeType: 'OAuth2PasswordBearer' | 'OAuth2AuthorizationCodeBearer' | 'HTTPBearer' | 'HTTPBasic' | 'APIKeyHeader' | 'APIKeyQuery' | 'APIKeyCookie';
  authType: AuthType;
  tokenUrl?: string;
  keyName?: string;
  autoError: boolean;
  line: number;
  filePath: string;
}

export class AuthRegistry {
  private schemes = new Map<string, SecuritySchemeInfo>();

  registerSchemes(file: PythonParsedFile): void {
    for (const assign of file.assignments) {
      if (!assign.callName || !assign.rawArgs) continue;

      let schemeType: SecuritySchemeInfo['schemeType'] | undefined = undefined;
      let authType: AuthType = 'custom';
      let keyName: string | undefined = undefined;
      let tokenUrl: string | undefined = undefined;

      const autoErrorStr = extractKwarg(assign.rawArgs, 'auto_error');
      const autoError = autoErrorStr !== 'False';

      switch (assign.callName) {
        case 'OAuth2PasswordBearer':
          schemeType = 'OAuth2PasswordBearer';
          authType = 'bearer';
          tokenUrl = extractLiteralString(extractKwarg(assign.rawArgs, 'tokenUrl'));
          break;
        case 'OAuth2AuthorizationCodeBearer':
          schemeType = 'OAuth2AuthorizationCodeBearer';
          authType = 'bearer';
          break;
        case 'HTTPBearer':
          schemeType = 'HTTPBearer';
          authType = 'bearer';
          break;
        case 'HTTPBasic':
          schemeType = 'HTTPBasic';
          authType = 'custom';
          break;
        case 'APIKeyHeader':
          schemeType = 'APIKeyHeader';
          authType = 'apiKey';
          keyName = extractLiteralString(extractKwarg(assign.rawArgs, 'name'));
          break;
        case 'APIKeyQuery':
          schemeType = 'APIKeyQuery';
          authType = 'apiKey';
          keyName = extractLiteralString(extractKwarg(assign.rawArgs, 'name'));
          break;
        case 'APIKeyCookie':
          schemeType = 'APIKeyCookie';
          authType = 'cookie';
          keyName = extractLiteralString(extractKwarg(assign.rawArgs, 'name'));
          break;
        default:
          if (/fastapi_users|FastAPIUsers|authx|fastapi_jwt_auth|AuthX/.test(assign.callName)) {
            authType = 'bearer';
          }
      }

      if (schemeType) {
        this.schemes.set(assign.name, {
          name: assign.name,
          schemeType,
          authType,
          tokenUrl,
          keyName,
          autoError,
          line: assign.line,
          filePath: file.filePath,
        });
      }
    }
  }

  getScheme(name: string): SecuritySchemeInfo | undefined {
    return this.schemes.get(name);
  }

  determineAuth(
    depNames: string[],
    functions: Map<string, PythonFunction>,
    filePath: string,
    line: number,
  ): AuthDefinition {
    // 1. Check direct security scheme matches
    for (const name of depNames) {
      const scheme = this.schemes.get(name);
      if (scheme) {
        const details = scheme.autoError ? undefined : 'auto_error=False does not enforce authentication by itself (weak evidence)';
        return {
          type: scheme.authType,
          ...(details ? { details } : {}),
          evidence: {
            filePath: scheme.filePath,
            line: scheme.line,
            signal: `Depends:${name}`,
          },
        };
      }
    }

    // 2. Check functions that raise HTTPException(401/403) or reference schemes
    for (const name of depNames) {
      const fn = functions.get(name);
      if (fn) {
        const authRaise = fn.raises.find((r) => r.statusCode === 401 || r.statusCode === 403);
        if (authRaise) {
          const type: AuthType = /bearer|token|jwt|oauth/i.test(name) ? 'bearer' : /apikey|api_key/i.test(name) ? 'apiKey' : 'custom';
          return {
            type,
            evidence: {
              filePath,
              line: authRaise.line,
              signal: `Depends:${name}`,
            },
          };
        }
      }
    }

    // 3. Fallback to name heuristic (matching existing baseline)
    const name = depNames.find((item) => /oauth|jwt|bearer|token|auth|security|apikey|api_key|require|protect/i.test(item));
    if (!name) {
      return { type: 'unknown' };
    }
    const lowered = name.toLowerCase();
    const type = /bearer|oauth|jwt|token/.test(lowered) ? 'bearer' : /api.?key/.test(lowered) ? 'apiKey' : 'custom';
    return {
      type,
      evidence: {
        filePath,
        line,
        signal: `Depends:${name}`,
      },
    };
  }
}
