import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { describe, it, expect } from 'vitest';
import { FastifyAdapter } from '../src/index.js';
describe('Fastify scoped hook evidence', () => {
  it('inherits parent hooks but isolates siblings and orders lifecycle before route hooks', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'mantis-fastify-hooks-'));
    try {
      await writeFile(path.join(root, 'app.js'), `import Fastify from 'fastify'; const app = Fastify();
        app.addHook('preHandler', async function globalHook() {});
        app.register(async child => {
          child.addHook('onRequest', async function childHook() {});
          child.get('/private', { preHandler: async function routeHook() {} }, async () => {});
        });
        app.register(async sibling => { sibling.get('/sibling', async () => {}); });
        app.get('/root', async () => {});
        app.addHook('onRequest', async function lateHook() {});
      `);
      const model = await new FastifyAdapter().scan(root);
      const names = (url: string) => model.endpoints.find(e => e.path === url && e.method === 'GET')!.middleware.map(m => typeof m === 'string' ? m : m.name);
      expect(names('/private')).toEqual(['onRequest:childHook','onRequest:lateHook','preHandler:globalHook','preHandler:routeHook']);
      expect(names('/sibling')).toEqual(['onRequest:lateHook','preHandler:globalHook']);
      expect(names('/root')).toEqual(['onRequest:lateHook','preHandler:globalHook']);
      expect(model.endpoints.every(e => e.auth.type === 'unknown')).toBe(true);
    } finally { await rm(root, {recursive:true,force:true}); }
  });
});
