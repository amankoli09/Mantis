import { describe, expect, it } from 'vitest';
import { extractHandlerInputs, extractPathParams, resolveStructHierarchy } from '../src/inputs.js';
import { parseGoFile } from '../src/go-parser.js';

describe('inputs', () => {
  it('extracts path parameters from Go 1.22, chi, and Gin patterns', () => {
    expect(extractPathParams('/items/{id}', 'main.go', 10)).toEqual([
      expect.objectContaining({ name: 'id', in: 'path', required: true }),
    ]);

    expect(extractPathParams('/files/{path...}', 'main.go', 10)).toEqual([
      expect.objectContaining({ name: 'path', in: 'path', required: true }),
    ]);

    expect(extractPathParams('/{$}', 'main.go', 10)).toEqual([]);

    expect(extractPathParams('/items/{id:[0-9]+}', 'main.go', 10)).toEqual([
      expect.objectContaining({ name: 'id', in: 'path', required: true }),
    ]);

    expect(extractPathParams('/users/:id', 'main.go', 10)).toEqual([
      expect.objectContaining({ name: 'id', in: 'path', required: true }),
    ]);
  });

  it('extracts query and header parameters from handler body reads', () => {
    const fn = {
      name: 'handler',
      params: [],
      bodyText: `
        q := r.URL.Query().Get("search")
        token := r.Header.Get("X-API-Key")
      `,
      file: 'main.go',
      line: 5,
      startLine: 5,
      endLine: 8,
      checkedMethods: [],
    };

    const params = extractHandlerInputs(fn, '/search', 'main.go', 15);
    expect(params).toContainEqual(expect.objectContaining({ name: 'search', in: 'query' }));
    expect(params).toContainEqual(expect.objectContaining({ name: 'X-API-Key', in: 'header' }));
  });

  it('resolves struct tags from DTO bindings', async () => {
    const dtoCode = `
package main

type Base struct {
  TenantID string \`header:"X-Tenant-ID" validate:"required"\`
}

type CreateUserRequest struct {
  Base
  Name string \`json:"name" binding:"required"\`
  Role *string \`json:"role,omitempty"\`
  QueryFilter string \`query:"filter"\`
}
`;
    const file = await parseGoFile('dto.go', 'dto.go', dtoCode);
    const fields = resolveStructHierarchy('CreateUserRequest', [file]);
    expect(fields.length).toBe(4);

    const fn = {
      name: 'createUser',
      params: [],
      bodyText: `
        var dto CreateUserRequest
        if err := c.ShouldBindJSON(&dto); err != nil { return }
      `,
      file: 'main.go',
      line: 10,
      startLine: 10,
      endLine: 15,
      checkedMethods: [],
    };

    const params = extractHandlerInputs(fn, '/users', 'main.go', 20, [file]);
    expect(params).toContainEqual(expect.objectContaining({ name: 'name', in: 'body', required: true }));
    expect(params).toContainEqual(expect.objectContaining({ name: 'role', in: 'body', required: false }));
    expect(params).toContainEqual(expect.objectContaining({ name: 'X-Tenant-ID', in: 'header', required: true }));
    expect(params).toContainEqual(expect.objectContaining({ name: 'filter', in: 'query' }));
  });
});
