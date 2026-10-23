import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import AjvDraft04 from 'ajv-draft-04';
import SwaggerParser from '@apidevtools/swagger-parser';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..', '..');

describe('Golden export files validation (fixtures/nested-routers)', () => {
  const postmanGoldenPath = resolve(REPO_ROOT, 'fixtures/nested-routers/expected.postman_collection.json');
  const postmanSchemaPath = resolve(REPO_ROOT, 'fixtures/nested-routers/postman-collection-v2.1.schema.json');
  const httpGoldenPath = resolve(REPO_ROOT, 'fixtures/nested-routers/expected.http');
  const openapiGoldenPath = resolve(REPO_ROOT, 'fixtures/nested-routers/expected.openapi.json');

  it('Postman collection validates against official Collection v2.1 schema', () => {
    const rawCollection = readFileSync(postmanGoldenPath, 'utf-8');
    const collection = JSON.parse(rawCollection);
    const rawSchema = readFileSync(postmanSchemaPath, 'utf-8');
    const schema = JSON.parse(rawSchema);

    const ajv = new AjvDraft04({ strict: false });
    const validate = ajv.compile(schema);
    const valid = validate(collection);

    if (!valid) {
      const errors = (validate.errors ?? []).map(
        (err) => `  [${err.instancePath}] ${err.message}`
      ).join('\n');
      throw new Error(`Postman Collection v2.1 validation failed:\n${errors}`);
    }

    expect(valid).toBe(true);
    expect(collection.info.schema).toBe('https://schema.getpostman.com/json/collection/v2.1.0/collection.json');
    expect(collection.variable).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'baseUrl' }),
        expect.objectContaining({ key: 'authToken' }),
      ])
    );
  });

  it('OpenAPI specification validates against OpenAPI 3.0 standard validator', async () => {
    const rawOpenApi = readFileSync(openapiGoldenPath, 'utf-8');
    const openapi = JSON.parse(rawOpenApi);

    const validated = (await SwaggerParser.validate(
      openapi as unknown as Parameters<typeof SwaggerParser.validate>[0]
    )) as { openapi?: string };
    expect(validated).toBeDefined();
    expect(validated.openapi).toBe('3.0.3');
  });

  it('.http file conforms to REST Client & JetBrains HTTP standards', () => {
    const rawHttp = readFileSync(httpGoldenPath, 'utf-8');

    // Variables at top
    expect(rawHttp).toContain('@baseUrl = http://localhost:3000');
    expect(rawHttp).toContain('@authToken = your-auth-token-here');

    // Grouping by prefix
    expect(rawHttp).toContain('### /api/admin');
    expect(rawHttp).toContain('### /api/products');
    expect(rawHttp).toContain('### /api/users');

    // Source line comments
    expect(rawHttp).toMatch(/# Source: fixtures\/nested-routers\/app\/routes\//);

    // Uncertain endpoints are summarized and disabled/commented
    expect(rawHttp).toContain('Uncertain Endpoints Summary:');
    expect(rawHttp).toContain('### [UNCERTAIN] GET /api/products/<getDetailSegment()>');
    expect(rawHttp).toContain('# GET {{baseUrl}}/api/products/<getDetailSegment()>');
  });

  it('exportPostman generates exact match with golden file', async () => {
    const rawModel = readFileSync(resolve(REPO_ROOT, 'fixtures/nested-routers/expected.model.json'), 'utf-8');
    const model = JSON.parse(rawModel);
    const rawGolden = readFileSync(postmanGoldenPath, 'utf-8');
    const golden = JSON.parse(rawGolden);

    const { exportPostman } = await import('../../packages/core/src/index.js');
    const actual = exportPostman(model);

    expect(actual).toEqual(golden);
  });

  it('exportHttp generates exact match with golden file', async () => {
    const rawModel = readFileSync(resolve(REPO_ROOT, 'fixtures/nested-routers/expected.model.json'), 'utf-8');
    const model = JSON.parse(rawModel);
    const golden = readFileSync(httpGoldenPath, 'utf-8');

    const { exportHttp } = await import('../../packages/core/src/index.js');
    const actual = exportHttp(model);

    expect(actual).toBe(golden);
  });

  it('exportOpenApi generates exact match with golden file', async () => {
    const rawModel = readFileSync(resolve(REPO_ROOT, 'fixtures/nested-routers/expected.model.json'), 'utf-8');
    const model = JSON.parse(rawModel);
    const rawGolden = readFileSync(openapiGoldenPath, 'utf-8');
    const golden = JSON.parse(rawGolden);

    const { exportOpenApi } = await import('../../packages/core/src/index.js');
    const actual = exportOpenApi(model);

    expect(actual).toEqual(golden);
  });

  it('No real secrets, tokens, or credentials exist in golden files', () => {
    const paths = [postmanGoldenPath, httpGoldenPath, openapiGoldenPath];
    const forbiddenPatterns = [
      /ghp_[a-zA-Z0-9]{36}/,
      /eyJ[a-zA-Z0-9_-]{10,}\.eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}/,
      /sk_live_[a-zA-Z0-9]{24}/,
      /AKIA[0-9A-Z]{16}/,
      /password\s*[:=]\s*["'][^"']+["']/i,
    ];

    for (const p of paths) {
      const content = readFileSync(p, 'utf-8');
      for (const pattern of forbiddenPatterns) {
        expect(content).not.toMatch(pattern);
      }
    }
  });
});
