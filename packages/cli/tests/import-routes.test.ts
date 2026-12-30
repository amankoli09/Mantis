import { describe, expect, it, vi } from 'vitest';
import { routeInventoryToOpenApi } from '../src/commands/import-routes.js';
import { openApiToModel } from '@mantis/core';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadSpecModel } from '../src/spec-project.js';

describe('runtime route inventory', () => {
  it('imports Laravel methods and optional path segments', () => {
    const doc = routeInventoryToOpenApi([{ method: 'GET|HEAD', uri: 'api/items/{id?}' }], 'laravel');
    const model = openApiToModel(JSON.stringify(doc), '/tmp/routes.json', '/tmp');
    expect(model.endpoints.map(e => e.id).sort()).toEqual([
      'GET /api/items', 'GET /api/items/:id', 'HEAD /api/items', 'HEAD /api/items/:id',
    ]);
  });
  it('rejects unsupported templates and methods', () => {
    const doc = routeInventoryToOpenApi([{ method: 'GET', path: '/files/{*rest}' }], 'generic');
    const model = openApiToModel(JSON.stringify(doc), '/tmp/routes.json', '/tmp');
    expect(model.endpoints[0]).toMatchObject({ path: '/files/:rest*', params: [{ name: 'rest', catchAll: true }] });
    expect(() => routeInventoryToOpenApi([{ method: 'ALL', path: '/' }], 'generic')).toThrow();
  });
  it('loads nested local references and rejects escaping references', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-refs-'));
    try {
      await fs.writeFile(path.join(dir, 'spec.yaml'), `openapi: 3.0.3
info: {title: Test, version: '1'}
paths:
  /items:
    get:
      responses:
        '200': {$ref: './responses.yaml#/ok'}
`);
      await fs.writeFile(path.join(dir, 'responses.yaml'), "ok: {description: OK, content: {application/json: {schema: {$ref: './schema.yaml#/Item'}}}}");
      await fs.writeFile(path.join(dir, 'schema.yaml'), 'Item: {type: object, properties: {id: {type: integer}}}');
      const model = await loadSpecModel(path.join(dir, 'spec.yaml'));
      expect(model.endpoints[0]?.responses[0]?.schema).toMatchObject({ type: 'object' });
      await fs.writeFile(path.join(dir, 'spec.yaml'), "openapi: 3.0.3\ninfo: {title: Test, version: '1'}\npaths: {/items: {$ref: '../outside.yaml'}}");
      await expect(loadSpecModel(path.join(dir, 'spec.yaml'))).rejects.toThrow();
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  });
  it('requires an explicit origin allowlist for remote references', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-remote-'));
    const fetchMock = vi.fn(async () => new Response('ok: {description: OK}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const file = path.join(dir, 'spec.yaml');
      await fs.writeFile(file, `openapi: 3.0.3
info: {title: Test, version: '1'}
paths:
  /items:
    get:
      responses:
        '200': {$ref: 'https://schemas.example.test/responses.yaml#/ok'}
`);
      vi.stubEnv('MANTIS_SPEC_ALLOWED_ORIGINS', '');
      await expect(loadSpecModel(file)).rejects.toThrow('not allowed');
      expect(fetchMock).not.toHaveBeenCalled();
      vi.stubEnv('MANTIS_SPEC_ALLOWED_ORIGINS', 'https://schemas.example.test');
      expect((await loadSpecModel(file)).endpoints).toHaveLength(1);
      expect(fetchMock).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
