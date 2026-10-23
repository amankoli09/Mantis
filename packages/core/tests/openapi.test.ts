import { describe, it, expect } from 'vitest';
import { exportOpenApi, expressPathToOpenApiPath, type ApiModel, type OpenApiDocument } from '../src/index.js';

describe('OpenAPI 3.0 Exporter', () => {
  it('converts express paths to openapi paths correctly', () => {
    expect(expressPathToOpenApiPath('/api/users/:id')).toBe('/api/users/{id}');
    expect(expressPathToOpenApiPath('/posts/:postId/comments/:commentId')).toBe(
      '/posts/{postId}/comments/{commentId}'
    );
    expect(expressPathToOpenApiPath('/health')).toBe('/health');
  });

  it('exports a complete ApiModel into an OpenAPI 3.0 specification', () => {
    const sampleModel: ApiModel = {
      modelVersion: '1.2.0',
      project: {
        name: 'test-api',
        framework: 'express',
        language: 'javascript',
        root: 'src',
      },
      endpoints: [
        {
          id: 'GET /api/users/:id',
          method: 'GET',
          path: '/api/users/:id',
          auth: { type: 'bearer' },
          effect: 'read',
          params: [
            {
              name: 'id',
              in: 'path',
              type: 'string',
              required: true,
              provenance: { kind: 'literal', filePath: 'routes.js', line: 10 },
            },
            {
              name: 'details',
              in: 'query',
              type: 'boolean',
              required: false,
              provenance: { kind: 'literal', filePath: 'routes.js', line: 11 },
            },
          ],
          responses: [],
          middleware: [],
          mountChain: [],
          provenance: { kind: 'literal', filePath: 'routes.js', line: 10 },
          confidence: 'confirmed',
          confidenceReason: null,
        },
        {
          id: 'POST /api/users',
          method: 'POST',
          path: '/api/users',
          auth: { type: 'none' },
          effect: 'write',
          params: [
            {
              name: 'email',
              in: 'body',
              type: 'string',
              required: true,
              schema: { type: 'string', format: 'email' },
              provenance: { kind: 'literal', filePath: 'routes.js', line: 20 },
            },
          ],
          responses: [],
          middleware: [],
          mountChain: [],
          provenance: { kind: 'literal', filePath: 'routes.js', line: 20 },
          confidence: 'confirmed',
          confidenceReason: null,
        },
      ],
      diagnostics: [],
    };

    const openapi: OpenApiDocument = exportOpenApi(sampleModel, { title: 'Custom Test API' });

    expect(openapi.openapi).toBe('3.0.3');
    expect(openapi.info.title).toBe('Custom Test API');
    expect(openapi.paths['/api/users/{id}']).toBeDefined();
    expect(openapi.paths['/api/users/{id}'].get).toBeDefined();

    const getOp = openapi.paths['/api/users/{id}']?.get;
    expect(getOp).toBeDefined();
    expect(getOp?.parameters).toHaveLength(2);
    expect(getOp?.parameters?.[0]).toMatchObject({
      name: 'id',
      in: 'path',
      required: true,
    });
    expect(getOp?.parameters?.[1]).toMatchObject({
      name: 'details',
      in: 'query',
      required: false,
    });
    expect(getOp?.security).toEqual([{ bearerAuth: [] }]);

    const postOp = openapi.paths['/api/users']?.post;
    expect(postOp).toBeDefined();
    expect(postOp?.requestBody).toBeDefined();
    const bodySchema = postOp?.requestBody?.content['application/json']?.schema;
    expect(bodySchema).toBeDefined();
    expect((bodySchema?.properties as Record<string, unknown> | undefined)?.email).toBeDefined();

    expect(openapi.components?.securitySchemes?.bearerAuth).toEqual({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });

    // Check extensions
    expect(getOp?.['x-mantis-confidence']).toBe('confirmed');
    expect(getOp?.['x-mantis-source']).toEqual({
      filePath: 'routes.js',
      line: 10,
    });
    // POST has auth none -> NO security requirement
    expect(postOp?.security).toBeUndefined();
  });

  it('marks uncertain endpoints with deprecated: true, x-mantis-confidence, and summary in info description', () => {
    const uncertainModel: ApiModel = {
      modelVersion: '1.2.0',
      project: { name: 'uncertain-api', framework: 'express', language: 'javascript', root: 'src' },
      endpoints: [
        {
          id: 'GET /dynamic/<expr()>',
          method: 'GET',
          path: '/dynamic/<expr()>',
          auth: { type: 'unknown' },
          effect: 'read',
          params: [],
          responses: [],
          middleware: [],
          mountChain: [],
          provenance: { kind: 'unresolved', filePath: 'dyn.js', line: 42, column: 5 },
          confidence: 'uncertain',
          confidenceReason: 'MT-R003',
        },
      ],
      diagnostics: [],
    };

    const doc = exportOpenApi(uncertainModel);
    expect(doc.paths['/dynamic/{dynamicSegment}']).toBeDefined();
    const op = doc.paths['/dynamic/{dynamicSegment}'].get;
    expect(op?.deprecated).toBe(true);
    expect(op?.['x-mantis-confidence']).toBe('uncertain');
    expect(op?.['x-mantis-confidence-reason']).toBe('MT-R003');
    expect(op?.summary).toBe('[UNCERTAIN] GET /dynamic/<expr()>');
    expect(op?.parameters?.[0]).toMatchObject({
      name: 'dynamicSegment',
      in: 'path',
      required: true,
    });
    expect(doc.info.description).toContain('Uncertain Endpoints (1)');
    expect(doc.info.description).toContain('MT-R003');
  });
});

