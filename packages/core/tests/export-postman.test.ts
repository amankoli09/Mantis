import { describe, it, expect } from 'vitest';
import AjvDraft04 from 'ajv-draft-04';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportPostman, type ApiModel } from '../src/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const schemaPath = resolve(__dirname, '../../../fixtures/nested-routers/postman-collection-v2.1.schema.json');

describe('Postman Collection v2.1 Exporter', () => {
  const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
  type AjvConstructor = new (opts?: Record<string, unknown>) => {
    compile: (s: unknown) => (data: unknown) => boolean;
  };
  const AjvClass = ((AjvDraft04 as unknown as { default?: AjvConstructor }).default ??
    AjvDraft04) as unknown as AjvConstructor;
  const ajv = new AjvClass({ strict: false });
  const validateSchema = ajv.compile(schema);

  it('exports a valid Postman Collection conforming to v2.1 schema', () => {
    const sampleModel: ApiModel = {
      modelVersion: '1.2.0',
      project: { name: 'sample-app', framework: 'express', language: 'javascript', root: 'src' },
      endpoints: [
        {
          id: 'GET /api/v1/users/:id',
          method: 'GET',
          path: '/api/v1/users/:id',
          auth: { type: 'bearer' },
          effect: 'read',
          params: [
            { name: 'id', in: 'path', type: 'string', required: true },
            { name: 'active', in: 'query', type: 'boolean', required: false },
          ],
          responses: [],
          middleware: [],
          mountChain: [],
          provenance: { kind: 'literal', filePath: 'src/routes/users.js', line: 15, column: 3 },
          confidence: 'confirmed',
          confidenceReason: null,
        },
        {
          id: 'POST /api/v1/users',
          method: 'POST',
          path: '/api/v1/users',
          auth: { type: 'bearer' },
          effect: 'write',
          params: [
            { name: 'username', in: 'body', type: 'string', required: true },
            { name: 'role', in: 'body', type: 'string', required: false },
          ],
          responses: [],
          middleware: [],
          mountChain: [],
          provenance: { kind: 'literal', filePath: 'src/routes/users.js', line: 30, column: 3 },
          confidence: 'confirmed',
          confidenceReason: null,
        },
      ],
      diagnostics: [],
    };

    const collection = exportPostman(sampleModel, { baseUrl: 'http://api.local:8080' });

    // Validate against official schema
    const isValid = validateSchema(collection);
    expect(isValid).toBe(true);

    // Assert structure
    expect(collection.info.schema).toBe('https://schema.getpostman.com/json/collection/v2.1.0/collection.json');
    expect(collection.info.name).toBe('sample-app');
    expect(collection.variable).toEqual([
      { key: 'baseUrl', value: 'http://api.local:8080', type: 'string' },
      { key: 'authToken', value: 'your-auth-token-here', type: 'string' },
    ]);

    // Grouping
    expect(collection.item).toHaveLength(1);
    expect(collection.item[0].name).toBe('/api/v1/users');
    expect(collection.item[0].item).toHaveLength(2);

    // POST /api/v1/users item
    const postItem = collection.item[0].item?.find((i) => i.name.startsWith('POST'));
    expect(postItem).toBeDefined();
    expect(postItem?.request?.body?.mode).toBe('raw');
    expect(postItem?.request?.body?.raw).toContain('"username": ""');
    expect(postItem?.request?.body?.raw).toContain('"role": ""');
    expect(postItem?.request?.header).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'Content-Type', value: 'application/json' }),
        expect.objectContaining({ key: 'Authorization', disabled: true }),
      ])
    );

    // GET /api/v1/users/:id item
    const getItem = collection.item[0].item?.find((i) => i.name.startsWith('GET'));
    expect(getItem).toBeDefined();
    expect(getItem?.request?.url.variable).toEqual([
      expect.objectContaining({ key: 'id' }),
    ]);
    expect(getItem?.request?.url.query).toEqual([
      expect.objectContaining({ key: 'active', disabled: true }),
    ]);
    expect(getItem?.request?.description).toContain('Source: src/routes/users.js:15:3');
  });

  it('marks uncertain endpoints with [UNCERTAIN] prefix and lists them in summary', () => {
    const uncertainModel: ApiModel = {
      modelVersion: '1.2.0',
      project: { name: 'app-with-uncertain', framework: 'express', language: 'javascript', root: 'src' },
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
          provenance: { kind: 'unresolved', filePath: 'src/dyn.js', line: 50, column: 7 },
          confidence: 'uncertain',
          confidenceReason: 'MT-R003',
        },
      ],
      diagnostics: [],
    };

    const collection = exportPostman(uncertainModel);
    const valid = validateSchema(collection);
    expect(valid).toBe(true);

    const folder = collection.item[0];
    const item = folder.item?.[0];
    expect(item?.name).toBe('[UNCERTAIN] GET /dynamic/<func()>');
    expect(item?.request?.description).toContain('WARNING: Uncertain endpoint (Reason: MT-R003)');
    expect(collection.info.description).toContain('### Uncertain Endpoints');
    expect(collection.info.description).toContain('GET /dynamic/<func()>');
  });
});
