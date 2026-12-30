import { describe, expect, it } from 'vitest';
import { openApiToModel, exportOpenApi, RunnerConfigSchema } from '../src/index.js';
import { resolveEndpointUrl } from '../src/helpers/planner-helpers.js';

describe('catch-all paths', () => {
  const spec = {
    openapi: '3.0.3', info: { title: 'Files', version: '1' },
    paths: { '/files/{path}': { get: {
      parameters: [{ name: 'path', in: 'path', required: true, schema: { type: 'string' }, 'x-mantis-catch-all': true }],
      responses: { '200': { description: 'OK' } },
    } } },
  };
  const model = openApiToModel(JSON.stringify(spec), '/tmp/files.json', '/tmp');
  const endpoint = model.endpoints[0]!;
  it('round trips the catch-all extension through OpenAPI', () => {
    const output = exportOpenApi(model);
    expect(output.paths['/files/{path}']?.get?.parameters?.[0]).toMatchObject({ 'x-mantis-catch-all': true });
    expect(openApiToModel(JSON.stringify(output), '/tmp/out.json', '/tmp').endpoints[0]?.path).toBe('/files/:path*');
  });
  it('encodes segments and rejects traversal', () => {
    const config = RunnerConfigSchema.parse({ baseUrl: 'http://127.0.0.1:4000', pathParamSamples: { path: 'a b/c' } });
    expect(resolveEndpointUrl(endpoint, config).url).toBe('http://127.0.0.1:4000/files/a%20b/c');
    for (const sample of ['../secret', 'a/../secret', '.', '']) {
      expect(resolveEndpointUrl(endpoint, { ...config, pathParamSamples: { path: sample } }).skip).toBeDefined();
    }
  });
});
