import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { describe, it, expect } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

async function scan(source: string) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mantis-fastify-schema-'));
  try {
    await writeFile(path.join(root, 'app.ts'), `import Fastify from 'fastify'; const app = Fastify(); ${source}`);
    return await new FastifyAdapter().scan(root);
  } finally { await rm(root, { recursive: true, force: true }); }
}
describe('declared Fastify JSON Schema', () => {
  it('resolves const schemas and records required input and response constraints', async () => {
    const model = await scan(`const body = {type: 'object', required: ['name'], properties: {name: {type: 'string', minLength: 2}, age: {type: 'integer', minimum: 0}}};
      app.post('/users/:id', {schema: {body, params: {type: 'object', properties: {id: {type: 'string'}}}, querystring: {type: 'object', properties: {limit: {type: 'integer'}}}, response: {201: {type: 'object', properties: {id: {type: 'string'}}}}}}, async () => {});`);
    const route = model.endpoints[0]!;
    expect(route.params.find(p => p.name === 'name')).toMatchObject({in: 'body', required: true, type: 'string', schema: {minLength: 2}, provenance: {kind: 'declared'}});
    expect(route.params.find(p => p.name === 'age')).toMatchObject({required: false, type: 'integer'});
    expect(route.params.find(p => p.name === 'id')).toMatchObject({in: 'path', required: true});
    expect(route.params.find(p => p.name === 'limit')).toMatchObject({in: 'query', required: false});
    expect(route.requestBody?.schema).toMatchObject({required: ['name']});
    expect(route.responses).toMatchObject([{statusCode: 201, schema: {type: 'object'}}]);
    expect(JSON.parse(JSON.stringify(route).split(model.project!.root).join('<fixture>'))).toMatchSnapshot();
  });
  it('does not execute dynamic schemas or resolve mutable bindings', async () => {
    const model = await scan(`let schema = getSchema(); app.post('/x', {schema}, () => {});`);
    expect(model.endpoints[0]!.params).toEqual([]);
    expect(model.diagnostics.some(d => d.message.includes('schema cannot be resolved'))).toBe(true);
  });
  it('retains unresolved references with a diagnostic and does not guess their fields', async () => {
    const model = await scan(`app.post('/x', {schema: {body: {$ref: 'User#'}}}, () => {});`);
    expect(model.endpoints[0]!.requestBody?.schema).toEqual({$ref: 'User#'});
    expect(model.endpoints[0]!.params).toEqual([]);
    expect(model.diagnostics.some(d => d.message.includes('reference or composition'))).toBe(true);
  });
});
