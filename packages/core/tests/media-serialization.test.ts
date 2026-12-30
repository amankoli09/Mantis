import { describe, expect, it } from 'vitest';
import { openApiToModel, planTests } from '../src/index.js';
import type { RunnerConfig } from '../src/index.js';

const config: RunnerConfig = {
  baseUrl: 'http://127.0.0.1:4000', skip: [], allowedEffects: ['read', 'write'],
  pathParamSamples: {}, limits: { timeoutMs: 5000, maxResponseBytes: 1024, maxRequests: 50, concurrency: 1, retries: 0 },
  allowRemote: false, followRedirects: false,
};
function baseline(media: string, schema: object) {
  const spec = JSON.stringify({ openapi: '3.0.3', info: { title: 'test', version: '1' }, paths: {
    '/submit': { post: { requestBody: { content: { [media]: { schema } } }, responses: { '200': { description: 'OK' } } } },
  } });
  const model = openApiToModel(spec, '/tmp/spec.json', '/tmp');
  return planTests(model, config).find(t => t.generatorId === 'valid-baseline')!.request;
}
describe('OpenAPI request media serialization', () => {
  it('encodes form fields and repeated values', () => {
    const request = baseline('application/x-www-form-urlencoded', { type: 'object', properties: {
      name: { type: 'string', enum: ['a b'] }, tags: { type: 'array', items: { type: 'string', enum: ['x'] } },
    } });
    expect(request.headers['content-type']).toBe('application/x-www-form-urlencoded');
    expect(new URLSearchParams(request.body).get('name')).toBe('a b');
    expect(new URLSearchParams(request.body).getAll('tags')).toEqual(['x']);
  });
  it('constructs multipart boundaries and file dispositions', () => {
    const request = baseline('multipart/form-data', { type: 'object', properties: { file: { type: 'string', format: 'binary' } } });
    expect(request.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/);
    expect(request.body).toContain('name="file"; filename="sample.bin"');
  });
  it('sends scalar text without JSON quoting', () => {
    const request = baseline('text/plain', { type: 'string', enum: ['hello world'] });
    expect(request.body).toBe('hello world');
    expect(request.headers['content-type']).toBe('text/plain');
  });
  it('serializes XML names, attributes and escaped text', () => {
    const request = baseline('application/xml', { type: 'object', xml: { name: 'item' }, properties: {
      id: { type: 'string', enum: ['a&b'], xml: { attribute: true } },
      title: { type: 'string', enum: ['<hello>'], xml: { name: 'label' } },
    } });
    expect(request.body).toBe('<item id="a&amp;b"><label>&lt;hello&gt;</label></item>');
  });
});
