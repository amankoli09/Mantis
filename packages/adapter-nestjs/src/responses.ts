import type { Node } from '@babel/types';
import type { HttpMethod, ResponseDefinition } from '@mantis/core';

const HTTP_STATUS_MAP: Record<string, number> = {
  OK: 200,
  CREATED: 201,
  ACCEPTED: 202,
  NON_AUTHORITATIVE_INFORMATION: 203,
  NO_CONTENT: 204,
  RESET_CONTENT: 205,
  PARTIAL_CONTENT: 206,
  MOVED_PERMANENTLY: 301,
  FOUND: 302,
  SEE_OTHER: 303,
  NOT_MODIFIED: 304,
  TEMPORARY_REDIRECT: 307,
  PERMANENT_REDIRECT: 308,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  NOT_ACCEPTABLE: 406,
  CONFLICT: 409,
  GONE: 410,
  UNPROCESSABLE_ENTITY: 422,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_SERVER_ERROR: 500,
  NOT_IMPLEMENTED: 501,
  BAD_GATEWAY: 502,
  SERVICE_UNAVAILABLE: 503,
  GATEWAY_TIMEOUT: 504,
};

function getDecoratorName(expr: Node): string | undefined {
  if (expr.type === 'Identifier') return expr.name;
  if (expr.type === 'CallExpression') return getDecoratorName(expr.callee);
  return undefined;
}

function resolveStatusCode(node: Node | undefined): number | undefined {
  if (!node) return undefined;
  if (node.type === 'NumericLiteral') return node.value;
  if (node.type === 'MemberExpression') {
    if (node.property.type === 'Identifier' && HTTP_STATUS_MAP[node.property.name]) {
      return HTTP_STATUS_MAP[node.property.name];
    }
  }
  return undefined;
}

/**
 * Extracts response definitions from method decorators like @HttpCode and @ApiResponse.
 */
export function extractResponses(
  decorators: Array<{ expression: Node }> | undefined,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _method?: HttpMethod,
): ResponseDefinition[] {
  const responses: ResponseDefinition[] = [];
  const seenCodes = new Set<number>();

  for (const dec of decorators ?? []) {
    const name = getDecoratorName(dec.expression);
    if (!name || dec.expression.type !== 'CallExpression') continue;
    const args = dec.expression.arguments as Node[];

    // @HttpCode(204) or @HttpCode(HttpStatus.NO_CONTENT)
    if (name === 'HttpCode') {
      const code = resolveStatusCode(args[0]);
      if (code && !seenCodes.has(code)) {
        seenCodes.add(code);
        responses.push({ statusCode: code });
      }
    }

    // @ApiResponse({ status: 200, description: '...' })
    if (name === 'ApiResponse' || name === 'ApiOkResponse' || name === 'ApiCreatedResponse') {
      let code: number | undefined;
      let description: string | undefined;

      if (name === 'ApiOkResponse') code = 200;
      else if (name === 'ApiCreatedResponse') code = 201;

      const arg0 = args[0];
      if (arg0 && arg0.type === 'ObjectExpression') {
        for (const prop of arg0.properties) {
          if (prop.type !== 'ObjectProperty' || prop.computed) continue;
          const key = prop.key.type === 'Identifier' ? prop.key.name : prop.key.type === 'StringLiteral' ? prop.key.value : undefined;
          if (key === 'status') {
            const parsed = resolveStatusCode(prop.value as Node);
            if (parsed) code = parsed;
          } else if (key === 'description' && prop.value.type === 'StringLiteral') {
            description = prop.value.value;
          }
        }
      }

      if (code && !seenCodes.has(code)) {
        seenCodes.add(code);
        responses.push({ statusCode: code, ...(description ? { description } : {}) });
      }
    }
  }

  return responses;
}
