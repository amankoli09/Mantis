import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { describe, it, expect } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

describe('imported Fastify handlers', () => {
  it('resolves named and default handlers and their evidence from the source module', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'mantis-fastify-handler-'));
    try {
      await writeFile(path.join(root, 'app.ts'), `import Fastify from 'fastify'; import main, { list as listUsers } from './handlers.js'; const app = Fastify(); app.get('/default', main); app.post('/users', listUsers);`);
      await writeFile(path.join(root, 'handlers.ts'), `import {writeFile} from 'node:fs/promises';\nexport default async function main(request) { return request.query.limit; }\nexport const list = async request => { await writeFile('a','b'); return request.body.name; };`);
      const model = await new FastifyAdapter().scan(root);
      const named = model.endpoints.find(endpoint => endpoint.method === 'POST')!;
      const fallback = model.endpoints.find(endpoint => endpoint.method === 'GET')!;
      expect(named.description).toContain('handlers.ts:3:');
      expect(named.params).toContainEqual(expect.objectContaining({name: 'name', in: 'body', provenance: expect.objectContaining({filePath: expect.stringContaining('handlers.ts')})}));
      expect(named.effect).toBe('write');
      expect(fallback.description).toContain('handlers.ts:2:');
      expect(fallback.params).toContainEqual(expect.objectContaining({name:'limit',in:'query'}));
      expect(model.diagnostics.filter(diagnostic => diagnostic.code === 'MT-I001')).toEqual([]);
    } finally { await rm(root, {recursive:true,force:true}); }
  });
  it('does not treat type-only imports or arbitrary modules as resolved handlers', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'mantis-fastify-handler-'));
    try {
      await writeFile(path.join(root,'app.ts'), `import Fastify from 'fastify'; import type { handler } from './handlers'; const app=Fastify(); app.get('/x',handler);`);
      await writeFile(path.join(root,'handlers.ts'), `export function handler() {}`);
      const model = await new FastifyAdapter().scan(root);
      expect(model.diagnostics.some(d => d.code === 'MT-I001')).toBe(true);
    } finally { await rm(root,{recursive:true,force:true}); }
  });
});
