import path from 'node:path';
import os from 'node:os';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../adapter-fastify/src/index.js';

const root = path.resolve(__dirname, 'fastify-app');

describe('Fastify runtime oracle', () => {
  it('matches the framework route table for direct and imported routes', async () => {
    const { app, routes, hookEvents } = await import('./fastify-app/app.js');
    try {
      await app.ready();
      const actual = (await new FastifyAdapter().scan(root)).endpoints
        .map((endpoint) => `${endpoint.method} ${endpoint.path}`).sort();
      expect(actual).toEqual([...routes].sort());
      expect((await app.inject('/api/users/42')).json()).toEqual({ id: '42' });
      const schemaRoute = (await new FastifyAdapter().scan(root)).endpoints.find(e => e.path === '/schema')!;
      expect(schemaRoute.params.find(p => p.name === 'name')).toMatchObject({ required: true, type: 'string', schema: { minLength: 2 } });
      for (const payload of [{}, { name: 'x' }, { name: 'ok', age: -1 }]) {
        expect((await app.inject({ method: 'POST', url: '/schema', payload })).statusCode).toBe(400);
      }
      const accepted = await app.inject({ method: 'POST', url: '/schema', payload: { name: 'ok', age: 2 } });
      expect(accepted.statusCode).toBe(200);
      expect(accepted.json()).toEqual({ name: 'ok' });

      const authModel = await new FastifyAdapter().scan(root);
      const imported = authModel.endpoints.find(e => e.path === '/imported-handler')!;
      expect(imported.description).toContain('handlers.js:1:');
      expect(imported.params).toEqual(expect.arrayContaining([
        expect.objectContaining({name:'name',in:'body'}),
        expect.objectContaining({name:'limit',in:'query'}),
      ]));
      const importedResponse = await app.inject({method:'POST',url:'/imported-handler?limit=3',payload:{name:'fixture'}});
      expect(importedResponse.json()).toEqual({name:'fixture',query:'3'});
      expect(authModel.endpoints.find(e => e.path === '/jwt/protected')!.auth.type).toBe('bearer');
      expect(authModel.endpoints.find(e => e.path === '/jwt/open')!.auth.type).toBe('unknown');
      expect((await app.inject('/jwt/protected')).statusCode).toBe(401);
      expect((await app.inject('/jwt/open')).statusCode).toBe(200);
      expect(authModel.endpoints.find(e => e.path === '/bearer/protected')!.auth.type).toBe('bearer');
      expect(authModel.endpoints.find(e => e.path === '/bearer/open')!.auth.type).toBe('unknown');
      expect((await app.inject('/bearer/protected')).statusCode).toBe(401);
      expect((await app.inject({url:'/bearer/protected',headers:{authorization:'Bearer trusted-fixture-token'}})).statusCode).toBe(200);
      expect((await app.inject('/bearer/open')).statusCode).toBe(200);
      expect(authModel.endpoints.find(e => e.path === '/basic/protected')!.auth.type).toBe('custom');
      expect(authModel.endpoints.find(e => e.path === '/basic/open')!.auth.type).toBe('unknown');
      expect((await app.inject('/basic/protected')).statusCode).toBe(401);
      expect((await app.inject({url:'/basic/protected',headers:{authorization:'Basic '+Buffer.from('fixture-user:fixture-password').toString('base64')}})).statusCode).toBe(200);
      expect((await app.inject({url:'/basic/protected',headers:{authorization:'Basic '+Buffer.from('fixture-user:wrong').toString('base64')}})).statusCode).toBe(401);
      expect((await app.inject('/basic/open')).statusCode).toBe(200);
      const zodRoute = authModel.endpoints.find(e => e.path === '/zod')!;
      expect(zodRoute.params.find(p => p.name === 'name')).toMatchObject({required:true,type:'string',schema:{minLength:2}});
      expect(zodRoute.params.find(p => p.name === 'age')).toMatchObject({required:false,type:'integer',schema:{minimum:0}});
      expect((await app.inject({method:'POST',url:'/zod',payload:{name:'ok'}})).statusCode).toBe(200);
      expect((await app.inject({method:'POST',url:'/zod',payload:{name:'x'}})).statusCode).toBe(400);
      expect((await app.inject({method:'POST',url:'/zod',payload:{name:'ok',age:-1}})).statusCode).toBe(400);
      const typebox = await import('./fastify-app/typebox.js');
      const hookModel = await new FastifyAdapter().scan(root);
      expect(hookModel.endpoints.find(e => e.path === '/typebox')!.requestBody!.schema).toEqual(JSON.parse(JSON.stringify(typebox.body)));
      expect((await app.inject({method:'POST', url:'/typebox', payload:{title:'ok',count:1}})).statusCode).toBe(200);
      expect((await app.inject({method:'POST', url:'/typebox', payload:{title:'x',count:1}})).statusCode).toBe(400);
      expect((await app.inject({method:'POST', url:'/typebox', payload:{title:'ok'}})).statusCode).toBe(400);
      for (const url of ['/hooks/private', '/hooks/sibling']) {
        hookEvents.length = 0;
        expect((await app.inject(url)).statusCode).toBe(200);
        const inferred = hookModel.endpoints.find(e => e.method === 'GET' && e.path === url)!.middleware
          .map(hook => typeof hook === 'string' ? hook : hook.name);
        expect(inferred).toEqual(hookEvents);
      }

      // A changed fixture must disagree with the original live route table.
      const mutated = await mkdtemp(path.join(os.tmpdir(), 'mantis-oracle-mutation-'));
      try {
        await cp(root, mutated, { recursive: true });
        const file = path.join(mutated, 'users.js');
        await writeFile(file, (await readFile(file, 'utf8')).replace('/users/:id', '/members/:id'));
        const changed = (await new FastifyAdapter().scan(mutated)).endpoints
          .map((endpoint) => `${endpoint.method} ${endpoint.path}`).sort();
        expect(changed).not.toEqual([...routes].sort());
      } finally {
        await rm(mutated, { recursive: true, force: true });
      }
    } finally {
      await app.close();
    }
  });
});
