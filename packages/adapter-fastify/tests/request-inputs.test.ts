import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { describe, it, expect } from 'vitest';
import { FastifyAdapter } from '../src/index.js';
async function scan(handler: string) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mantis-fastify-inputs-'));
  try {
    await writeFile(path.join(root, 'app.js'), `import Fastify from 'fastify'; const app = Fastify(); app.post('/users/:id', ${handler});`);
    return (await new FastifyAdapter().scan(root)).endpoints[0]!;
  } finally { await rm(root, { recursive: true, force: true }); }
}
describe('Fastify request binding evidence', () => {
  it('extracts direct accesses and destructuring without guessing required or type', async () => {
    const route = await scan(`async request => { const {limit: count} = request.query; return [request.params.id, request.body.name, request.headers['x-key'], count]; }`);
    expect(route.params).toEqual(expect.arrayContaining([
      expect.objectContaining({name: 'id', in: 'path', required: true}),
      expect.objectContaining({name: 'limit', in: 'query', required: 'unknown'}),
      expect.objectContaining({name: 'name', in: 'body', required: 'unknown'}),
      expect.objectContaining({name: 'x-key', in: 'header', required: 'unknown'}),
    ]));
    expect(route.params).toHaveLength(4);
  });
  it('does not collect unrelated objects or nested callbacks', async () => {
    const route = await scan(`async req => { const other = {query: {fake: 1}}; function nested(req) { return req.query.hidden; } return [other.query.fake, req.query.real]; }`);
    expect(route.params.map(p => p.name)).toEqual(['id', 'real']);
  });
  it('supports destructured handler parameter fields', async () => {
    const route = await scan(`async ({ query: { search }, body: { name: value } }) => [search, value]`);
    expect(route.params.map(p => [p.in,p.name])).toEqual([['path','id'],['query','search'],['body','name']]);
  });
});
