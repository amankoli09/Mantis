import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

describe('conditional Fastify registration', () => {
  it.each([
    ['logical AND', "enabled && app.get('/x', async()=>{});"],
    ['logical OR', "enabled || app.get('/x', async()=>{});"],
    ['nullish', "enabled ?? app.get('/x', async()=>{});"],
    ['switch', "switch(flag){case 'x': app.get('/x',async()=>{});}"],
    ['try', "try { app.get('/x',async()=>{}); } catch {}"],
    ['loop', "for(const item of items) app.get('/x',async()=>{});"],
  ])('marks %s route discovery uncertain', async (_name, source) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'mantis-fastify-conditional-'));
    try {
      await writeFile(path.join(root,'app.js'), `import Fastify from 'fastify'; const app=Fastify(); ${source}`);
      const model = await new FastifyAdapter().scan(root);
      const route = model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path === '/x');
      expect(route).toMatchObject({confidence:'uncertain',confidenceReason:'MT-R005'});
      expect(model.diagnostics.some(d => d.code === 'MT-R005' && d.line !== undefined)).toBe(true);
    } finally { await rm(root,{recursive:true,force:true}); }
  });
});
