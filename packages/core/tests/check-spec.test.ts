import { describe, it, expect } from 'vitest';
import {
  canonicalizePath,
  extractServerBasePath,
  parseOpenApiSpec,
  checkSpecVsModel,
  formatSpecCheckJson,
  formatSpecCheckTerminal,
  formatSpecCheckMarkdown,
  filterFindings,
  type ApiModel,
  type Endpoint,
  type ParsedSpec,
  type Baseline,
} from '../src/index.js';

describe('OpenAPI Spec Checker (Core)', () => {
  describe('Path Canonicalization & Base Path Extraction', () => {
    it('normalizes OpenAPI curly brace templates to Express colons', () => {
      expect(canonicalizePath('/users/{id}')).toBe('/users/:id');
      expect(canonicalizePath('/teams/{teamId}/members/{memberId}')).toBe(
        '/teams/:teamId/members/:memberId'
      );
      expect(canonicalizePath('/items/')).toBe('/items');
      expect(canonicalizePath('/')).toBe('/');
    });

    it('extracts pathname from server URLs', () => {
      expect(extractServerBasePath('http://localhost:3000/api/v1')).toBe('/api/v1');
      expect(extractServerBasePath('https://api.example.com/v2/')).toBe('/v2');
      expect(extractServerBasePath('http://localhost:8080')).toBe('');
      expect(extractServerBasePath('/api/v3')).toBe('/api/v3');
    });
  });

  describe('Spec Parser', () => {
    it('parses valid YAML and extracts endpoints, parameters, and security', () => {
      const yamlSpec = `
openapi: 3.0.0
info:
  title: Test API
  version: 1.0.0
servers:
  - url: https://api.example.com/api
paths:
  /users/{id}:
    get:
      summary: Get user by ID
      parameters:
        - name: id
          in: path
          required: true
        - name: detail
          in: query
          required: true
      responses:
        '200':
          description: OK
`;
      const spec = parseOpenApiSpec(yamlSpec, 'test.yaml');
      expect(spec.title).toBe('Test API');
      expect(spec.servers).toEqual(['https://api.example.com/api']);
      expect(spec.serverBasePaths).toEqual(['/api']);
      expect(spec.endpoints).toHaveLength(1);
      expect(spec.endpoints[0]!.method).toBe('GET');
      expect(spec.endpoints[0]!.path).toBe('/users/{id}');
      expect(spec.endpoints[0]!.parameters).toHaveLength(2);
      expect(spec.endpoints[0]!.parameters.find((p) => p.name === 'detail')?.required).toBe(true);
    });

    it('parses valid JSON spec', () => {
      const jsonSpec = JSON.stringify({
        openapi: '3.0.1',
        info: { title: 'JSON API', version: '2.0.0' },
        paths: {
          '/status': {
            get: {
              summary: 'Check status',
              responses: { '200': { description: 'OK' } },
            },
          },
        },
      });
      const spec = parseOpenApiSpec(jsonSpec, 'test.json');
      expect(spec.title).toBe('JSON API');
      expect(spec.endpoints).toHaveLength(1);
      expect(spec.endpoints[0]!.method).toBe('GET');
      expect(spec.endpoints[0]!.path).toBe('/status');
    });

    it('throws descriptive error on malformed YAML or JSON', () => {
      expect(() => parseOpenApiSpec('invalid: [unclosed', 'bad.yaml')).toThrow(
        /Failed to parse OpenAPI document/
      );
    });
  });

  describe('checkSpecVsModel', () => {
    function makeBaseModel(endpoints: Endpoint[]): ApiModel {
      return {
        modelVersion: '1.2.0',
        project: { root: '/test', framework: 'express', language: 'javascript' },
        endpoints,
        diagnostics: [],
      };
    }

    function createMockEndpoint(overrides: Partial<Endpoint> = {}): Endpoint {
      return {
        id: overrides.id ?? 'GET /test',
        method: overrides.method ?? 'GET',
        path: overrides.path ?? '/test',
        params: overrides.params ?? [],
        auth: overrides.auth ?? { type: 'none' },
        provenance: overrides.provenance ?? {
          kind: 'literal',
          filePath: 'routes/test.js',
          line: 1,
        },
        confidence: overrides.confidence ?? 'confirmed',
        confidenceReason: overrides.confidenceReason,
        effect: overrides.effect ?? 'read',
        responses: overrides.responses ?? [],
        middleware: overrides.middleware ?? [],
      };
    }

    it('reports no discrepancies when spec and code match exactly', () => {
      const spec: ParsedSpec = {
        title: 'Perfect Match API',
        servers: ['/api'],
        serverBasePaths: ['/api'],
        endpoints: [
          {
            method: 'GET',
            path: '/users/:id',
            parameters: [{ name: 'id', in: 'path', required: true }],
          },
        ],
      };

      const model = makeBaseModel([
        createMockEndpoint({
          id: 'GET /api/users/:id',
          method: 'GET',
          path: '/api/users/:id',
          params: [{ name: 'id', in: 'path', required: true }],
          auth: { type: 'none' },
          provenance: { kind: 'literal', filePath: 'routes/users.js', line: 10 },
          confidence: 'confirmed',
        }),
      ]);

      const result = checkSpecVsModel(spec, model);
      expect(result.findings).toHaveLength(0);
      expect(result.summary.matchedEndpoints).toBe(1);
      expect(result.summary.totalFindings).toBe(0);
    });

    it('detects MT-S001: endpoint in code but missing from spec', () => {
      const spec: ParsedSpec = {
        servers: [],
        serverBasePaths: [],
        endpoints: [],
      };

      const model = makeBaseModel([
        createMockEndpoint({
          id: 'GET /hidden/endpoint',
          method: 'GET',
          path: '/hidden/endpoint',
          provenance: { kind: 'literal', filePath: 'routes/hidden.js', line: 5 },
          confidence: 'confirmed',
        }),
      ]);

      const result = checkSpecVsModel(spec, model);
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]!.ruleId).toBe('MT-S001');
      expect(result.findings[0]!.endpointId).toBe('GET /hidden/endpoint');
    });

    it('detects MT-S002: endpoint in spec but missing from code', () => {
      const spec: ParsedSpec = {
        servers: [],
        serverBasePaths: [],
        endpoints: [
          {
            method: 'DELETE',
            path: '/abandoned/resource',
            parameters: [],
            line: 42,
          },
        ],
      };

      const model = makeBaseModel([]);

      const result = checkSpecVsModel(spec, model, 'openapi.yaml');
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]!.ruleId).toBe('MT-S002');
      expect(result.findings[0]!.endpointId).toBe('DELETE /abandoned/resource');
      expect(result.findings[0]!.source.file).toBe('openapi.yaml');
      expect(result.findings[0]!.source.line).toBe(42);
    });

    it('detects MT-S003: method mismatch on matching path', () => {
      const spec: ParsedSpec = {
        servers: [],
        serverBasePaths: [],
        endpoints: [
          {
            method: 'PUT',
            path: '/api/v1/resource/:id',
            parameters: [],
          },
        ],
      };

      const model = makeBaseModel([
        createMockEndpoint({
          id: 'PATCH /api/v1/resource/:id',
          method: 'PATCH',
          path: '/api/v1/resource/:id',
          provenance: { kind: 'literal', filePath: 'routes/resource.js', line: 15 },
          confidence: 'confirmed',
        }),
      ]);

      const result = checkSpecVsModel(spec, model);
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]!.ruleId).toBe('MT-S003');
      expect(result.findings[0]!.message).toContain(
        'OpenAPI spec defines PUT, but code implements PATCH'
      );
    });

    it('detects MT-S004: parameter required by spec is never read in code', () => {
      const spec: ParsedSpec = {
        servers: [],
        serverBasePaths: [],
        endpoints: [
          {
            method: 'GET',
            path: '/search',
            parameters: [{ name: 'query', in: 'query', required: true }],
          },
        ],
      };

      const model = makeBaseModel([
        createMockEndpoint({
          id: 'GET /search',
          method: 'GET',
          path: '/search',
          params: [], // Handler never accessed query
          provenance: { kind: 'literal', filePath: 'routes/search.js', line: 20 },
          confidence: 'confirmed',
        }),
      ]);

      const result = checkSpecVsModel(spec, model);
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]!.ruleId).toBe('MT-S004');
      expect(result.findings[0]!.message).toContain('Parameter "query" is required by OpenAPI spec');
    });

    it('detects MT-S005: parameter read in code is not listed in spec', () => {
      const spec: ParsedSpec = {
        servers: [],
        serverBasePaths: [],
        endpoints: [
          {
            method: 'POST',
            path: '/items',
            parameters: [],
            requestBodyProperties: ['title'],
          },
        ],
      };

      const model = makeBaseModel([
        createMockEndpoint({
          id: 'POST /items',
          method: 'POST',
          path: '/items',
          params: [
            { name: 'title', in: 'body', required: true },
            { name: 'secretKey', in: 'body', required: false },
          ],
          provenance: { kind: 'literal', filePath: 'routes/items.js', line: 12 },
          confidence: 'confirmed',
        }),
      ]);

      const result = checkSpecVsModel(spec, model);
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]!.ruleId).toBe('MT-S005');
      expect(result.findings[0]!.message).toContain('Parameter "secretKey" is read in code');
    });

    it('detects MT-S006: spec declares route secured but code has no auth evidence', () => {
      const spec: ParsedSpec = {
        servers: [],
        serverBasePaths: [],
        endpoints: [
          {
            method: 'GET',
            path: '/admin/settings',
            parameters: [],
            security: [{ bearerAuth: [] }],
          },
        ],
      };

      const model = makeBaseModel([
        createMockEndpoint({
          id: 'GET /admin/settings',
          method: 'GET',
          path: '/admin/settings',
          auth: { type: 'none' },
          provenance: { kind: 'literal', filePath: 'routes/admin.js', line: 8 },
          confidence: 'confirmed',
        }),
      ]);

      const result = checkSpecVsModel(spec, model);
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]!.ruleId).toBe('MT-S006');
      expect(result.findings[0]!.message).toContain(
        'OpenAPI spec declares "GET /admin/settings" as secured'
      );
    });

    it('never reports uncertain endpoints as missing in MT-S001 or MT-S002', () => {
      const spec: ParsedSpec = {
        servers: [],
        serverBasePaths: [],
        endpoints: [
          {
            method: 'GET',
            path: '/api/uncertain/path',
            parameters: [],
          },
        ],
      };

      const model = makeBaseModel([
        createMockEndpoint({
          id: 'GET /api/uncertain/path',
          method: 'GET',
          path: '/api/uncertain/path',
          provenance: { kind: 'literal', filePath: 'routes/dynamic.js', line: 14 },
          confidence: 'uncertain',
          confidenceReason: 'MT-R003',
        }),
      ]);

      const result = checkSpecVsModel(spec, model);
      // Uncertain endpoints are separated and not flagged as MT-S001 or MT-S002
      expect(result.findings).toHaveLength(0);
      expect(result.uncertainEndpoints).toHaveLength(1);
      expect(result.summary.uncertainEndpointsCount).toBe(1);
    });

    it('matches routes across serverBasePaths option', () => {
      const spec: ParsedSpec = {
        servers: [],
        serverBasePaths: [],
        endpoints: [
          {
            method: 'GET',
            path: '/health',
            parameters: [],
          },
        ],
      };

      const model = makeBaseModel([
        createMockEndpoint({
          id: 'GET /api/v2/health',
          method: 'GET',
          path: '/api/v2/health',
          provenance: { kind: 'literal', filePath: 'routes/health.js', line: 3 },
          confidence: 'confirmed',
        }),
      ]);

      const result = checkSpecVsModel(spec, model, 'spec.yaml', {
        serverBasePath: '/api/v2',
      });
      expect(result.findings).toHaveLength(0);
      expect(result.summary.matchedEndpoints).toBe(1);
    });

    it('is compatible with baseline filtering', () => {
      const spec: ParsedSpec = {
        servers: [],
        serverBasePaths: [],
        endpoints: [],
      };

      const model = makeBaseModel([
        createMockEndpoint({
          id: 'GET /legacy/undocumented',
          method: 'GET',
          path: '/legacy/undocumented',
          provenance: { kind: 'literal', filePath: 'routes/legacy.js', line: 2 },
          confidence: 'confirmed',
        }),
      ]);

      const result = checkSpecVsModel(spec, model);
      expect(result.findings).toHaveLength(1);

      // Filter with empty baseline -> active
      const emptyBaseline: Baseline = {
        version: 1,
        diagnostics: [],
        findings: [],
      };
      const filterResult1 = filterFindings(result.findings, emptyBaseline);
      expect(filterResult1.activeFindings).toHaveLength(1);

      // Filter with matching suppression rule
      const filterResult2 = filterFindings(result.findings, undefined, [
        { rule: 'MT-S001', reason: 'Legacy undocumented endpoint accepted' },
      ]);
      expect(filterResult2.activeFindings).toHaveLength(0);
      expect(filterResult2.suppressedFindings).toHaveLength(1);
    });
  });

  describe('Formatters', () => {
    const mockResult = {
      specFile: 'test-spec.yaml',
      findings: [
        {
          ruleId: 'MT-S001',
          severity: 'warning' as const,
          confidence: 'high' as const,
          confidenceReason: 'Endpoint undocumented in spec',
          endpointId: 'GET /api/undocumented',
          message: 'Endpoint is undocumented in spec',
          evidence: {
            request: { method: 'GET' as const, path: '/api/undocumented' },
            response: { bodySnippet: 'Omitted from spec' },
          },
          source: { file: 'app.js', line: 10 },
        },
      ],
      uncertainEndpoints: [],
      summary: {
        matchedEndpoints: 5,
        totalFindings: 1,
        uncertainEndpointsCount: 0,
        byRule: { 'MT-S001': 1 },
      },
    };

    it('formats terminal output cleanly', () => {
      const output = formatSpecCheckTerminal(mockResult, 'test-spec.yaml');
      expect(output).toContain('Mantis Spec Check: test-spec.yaml');
      expect(output).toContain('Matched Endpoints:    5');
      expect(output).toContain('[MT-S001] WARNING GET /api/undocumented');
    });

    it('formats markdown report with tables', () => {
      const markdown = formatSpecCheckMarkdown(mockResult, 'test-spec.yaml');
      expect(markdown).toContain('# Mantis OpenAPI Spec Check Report');
      expect(markdown).toContain('| Matched Endpoints | 5 |');
      expect(markdown).toContain('`MT-S001`');
    });

    it('formats valid JSON', () => {
      const json = formatSpecCheckJson(mockResult);
      const parsed = JSON.parse(json);
      expect(parsed.summary.matchedEndpoints).toBe(5);
      expect(parsed.findings).toHaveLength(1);
    });
  });
});
