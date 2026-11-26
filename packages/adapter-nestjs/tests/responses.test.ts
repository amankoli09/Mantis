import { describe, expect, it } from 'vitest';
import { parse } from '@babel/parser';
import type { ClassDeclaration, ClassMethod, File } from '@babel/types';
import { extractResponses } from '../src/responses.js';

function parseFirstMethod(source: string): ClassMethod {
  const ast = parse(source, {
    sourceType: 'unambiguous',
    plugins: ['typescript', 'decorators-legacy', 'classProperties'],
  }) as unknown as File;
  const decl = ast.program.body[0] as ClassDeclaration;
  return decl.body.body[0] as ClassMethod;
}

describe('responses', () => {
  it('extracts explicit @HttpCode status codes', () => {
    const src = `
      class TestController {
        @HttpCode(204)
        deleteItem() {}
      }
    `;
    const method = parseFirstMethod(src);
    const responses = extractResponses(method.decorators ?? undefined, 'DELETE');
    expect(responses).toEqual([{ statusCode: 204 }]);
  });

  it('extracts @ApiResponse status code and description', () => {
    const src = `
      class TestController {
        @ApiResponse({ status: 200, description: 'Item retrieved successfully' })
        getItem() {}
      }
    `;
    const method = parseFirstMethod(src);
    const responses = extractResponses(method.decorators ?? undefined, 'GET');
    expect(responses).toEqual([{ statusCode: 200, description: 'Item retrieved successfully' }]);
  });

  it('returns empty array when no status decorators are present (preserves fixture goldens)', () => {
    const src = `
      class TestController {
        getItem() {}
      }
    `;
    const method = parseFirstMethod(src);
    const responses = extractResponses(method.decorators ?? undefined, 'GET');
    expect(responses).toEqual([]);
  });
});
