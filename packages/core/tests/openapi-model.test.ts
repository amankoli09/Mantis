import { describe, expect, it } from 'vitest';
import { openApiToModel, validateModel } from '../src/index.js';

const spec = `openapi: 3.0.3
info: {title: Items, version: '1'}
security: [{token: []}]
paths:
  /items/{id}:
    parameters:
      - {$ref: '#/components/parameters/Id'}
    get:
      responses:
        '200': {description: OK}
components:
  securitySchemes:
    token: {type: http, scheme: bearer}
  parameters:
    Id: {name: id, in: path, required: true, schema: {type: integer}}
`;

describe('standalone OpenAPI model', () => {
  it('resolves local references and records spec provenance and security', () => {
    const model = openApiToModel(spec, '/tmp/openapi.yaml', '/tmp');
    expect(validateModel(model).success).toBe(true);
    expect(model.endpoints[0]).toMatchObject({
      id: 'GET /items/:id', effect: 'read', auth: { type: 'bearer' },
      params: [{ name: 'id', in: 'path', type: 'integer' }],
      provenance: { kind: 'declared', filePath: '/tmp/openapi.yaml' },
    });
    expect(model.endpoints[0]!.provenance.line).toBeGreaterThan(1);
  });
  it.each([
    ['external', spec.replace('#/components/parameters/Id', 'https://example.com/id.yaml')],
    ['unresolved', spec.replace('#/components/parameters/Id', '#/components/parameters/Missing')],
    ['missing path parameter', spec.replace("- {$ref: '#/components/parameters/Id'}", '- {name: q, in: query}')],
    ['invalid version', spec.replace('3.0.3', '2.0')],
  ])('rejects %s input', (_name, content) => {
    expect(() => openApiToModel(content, '/tmp/spec.yaml', '/tmp')).toThrow();
  });
  it('rejects request media that the runner cannot serialize', () => {
    const content = spec.replace('    get:', `    post:\n      requestBody:\n        content:\n          application/yaml: {schema: {type: string}}\n      responses:\n        '200': {description: OK}\n    get:`);
    expect(() => openApiToModel(content, '/tmp/spec.yaml', '/tmp')).toThrow('Unsupported request media type');
  });
  it('retains hyphenated path parameter names', () => {
    const content = spec.replace('/items/{id}', '/items/{item-id}').replace('name: id,', 'name: item-id,');
    expect(openApiToModel(content, '/tmp/spec.yaml', '/tmp').endpoints[0]?.params[0]?.name).toBe('item-id');
  });
  it('retains recursive schemas without expanding forever', () => {
    const content = `openapi: 3.0.3
info: {title: Tree, version: '1'}
paths:
  /tree:
    post:
      requestBody:
        content:
          application/json:
            schema: {$ref: '#/components/schemas/Node'}
      responses: {'200': {description: OK}}
components:
  schemas:
    Node:
      type: object
      properties:
        child: {$ref: '#/components/schemas/Node'}
`;
    expect(openApiToModel(content, '/tmp/tree.yaml', '/tmp').endpoints).toHaveLength(1);
  });
});
