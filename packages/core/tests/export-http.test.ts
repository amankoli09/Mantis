import { describe, it, expect } from 'vitest';
import { exportHttp, type ApiModel } from '../src/index.js';

describe('.http Exporter', () => {
  it('exports endpoints grouped by prefix with top variables and disabled auth headers', () => {
    const sampleModel: ApiModel = {
      modelVersion: '1.2.0',
      project: { name: 'my-service', framework: 'express', language: 'javascript', root: 'src' },
      endpoints: [
        {
          id: 'GET /api/items',
          method: 'GET',
          path: '/api/items',
          auth: { type: 'bearer' },
          effect: 'read',
          params: [],
          responses: [],
          middleware: [],
          mountChain: [],
          provenance: { kind: 'literal', filePath: 'src/routes.js', line: 10, column: 1 },
          confidence: 'confirmed',
          confidenceReason: null,
        },
        {
          id: 'POST /api/items',
          method: 'POST',
          path: '/api/items',
          auth: { type: 'bearer' },
          effect: 'write',
          params: [
            { name: 'title', in: 'body', type: 'string', required: true },
          ],
          responses: [],
          middleware: [],
          mountChain: [],
          provenance: { kind: 'literal', filePath: 'src/routes.js', line: 20, column: 1 },
          confidence: 'confirmed',
          confidenceReason: null,
        },
      ],
      diagnostics: [],
    };

    const http = exportHttp(sampleModel, { baseUrl: 'http://localhost:5000' });

    // Variables
    expect(http).toContain('@baseUrl = http://localhost:5000');
    expect(http).toContain('@authToken = your-auth-token-here');

    // Header summary
    expect(http).toContain('# Project: my-service');
    expect(http).toContain('# Total Endpoints: 2 (Confirmed: 2, Uncertain: 0)');

    // Prefix section
    expect(http).toContain('### /api/items');

    // GET endpoint
    expect(http).toContain('### GET /api/items');
    expect(http).toContain('GET {{baseUrl}}/api/items');
    expect(http).toContain('Accept: application/json');
    expect(http).toContain('# Authorization: Bearer {{authToken}}');

    // POST endpoint
    expect(http).toContain('### POST /api/items');
    expect(http).toContain('POST {{baseUrl}}/api/items');
    expect(http).toContain('Content-Type: application/json');
    expect(http).toContain('"title": ""');
  });

  it('disables uncertain endpoints and summarizes them in header comment', () => {
    const uncertainModel: ApiModel = {
      modelVersion: '1.2.0',
      project: { name: 'dyn-service', framework: 'express', language: 'javascript', root: 'src' },
      endpoints: [
        {
          id: 'GET /dynamic/<func()>',
          method: 'GET',
          path: '/dynamic/<func()>',
          auth: { type: 'unknown' },
          effect: 'read',
          params: [],
          responses: [],
          middleware: [],
          mountChain: [],
          provenance: { kind: 'unresolved', filePath: 'src/dyn.js', line: 55, column: 7 },
          confidence: 'uncertain',
          confidenceReason: 'MT-R003',
        },
      ],
      diagnostics: [],
    };

    const http = exportHttp(uncertainModel);

    // Summary at top
    expect(http).toContain('Uncertain Endpoints Summary:');
    expect(http).toContain('# - GET /dynamic/<func()> (Reason: MT-R003, Source: src/dyn.js:55:7)');

    // Endpoint section
    expect(http).toContain('### [UNCERTAIN] GET /dynamic/<func()>');
    expect(http).toContain('# WARNING: Uncertain endpoint (Reason: MT-R003)');
    expect(http).toContain('# Disabled by default due to dynamic runtime path expression:');
    expect(http).toContain('# GET {{baseUrl}}/dynamic/<func()>');
  });
});
