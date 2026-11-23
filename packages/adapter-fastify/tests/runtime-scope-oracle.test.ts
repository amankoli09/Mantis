import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

const cache = path.resolve(__dirname, '../../oracle-fixtures/node_modules/.cache');

describe('Fastify runtime scope oracle', () => {
  it('checks hook order, sibling scope, and JWT rejection with real requests', async () => {
    await mkdir(cache, { recursive: true });
    const root = await mkdtemp(path.join(cache, 'scope-oracle-'));
    try {
      await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
      await writeFile(path.join(root, 'app.js'), `
import Fastify from 'fastify';
import jwt from '@fastify/jwt';
export const app = Fastify();
export const events = [];
app.register(jwt, {secret:'test-secret-for-oracle-only'});
app.addHook('onRequest', async function parent(){ events.push('onRequest:parent'); });
app.register(async child => {
  child.addHook('preHandler', async function nested(){ events.push('preHandler:nested'); });
  child.get('/private', {onRequest: async req => { await req.jwtVerify(); }}, async () => ({ok:true}));
  child.get('/nested', {preHandler: async function route(){ events.push('preHandler:route'); }}, async () => ({ok:true}));
});
app.get('/sibling', async () => ({ok:true}));
`);
      const model = await new FastifyAdapter().scan(root);
      const fixture = await import(pathToFileURL(path.join(root, 'app.js')).href);
      try {
        const nested = await fixture.app.inject('/nested');
        expect(nested.statusCode).toBe(200);
        const nestedModel = model.endpoints.find(e => e.method === 'GET' && e.path === '/nested')!;
        expect(nestedModel.middleware.map(m => typeof m === 'string' ? m : m.name)).toEqual(fixture.events);
        fixture.events.length = 0;
        expect((await fixture.app.inject('/sibling')).statusCode).toBe(200);
        const sibling = model.endpoints.find(e => e.method === 'GET' && e.path === '/sibling')!;
        expect(sibling.middleware.map(m => typeof m === 'string' ? m : m.name)).toEqual(fixture.events);
        const denied = await fixture.app.inject('/private');
        expect(denied.statusCode).toBe(401);
        expect(model.endpoints.find(e => e.method === 'GET' && e.path === '/private')!.auth.type).toBe('bearer');
        expect(sibling.auth.type).toBe('unknown');
      } finally { await fixture.app.close(); }
    } finally { await rm(root, {recursive:true,force:true}); }
  });
});

describe('Fastify plugin authentication request oracle', () => {
  it.each([
    { name:'bearer', plugin:'@fastify/bearer-auth', options:"{keys:new Set(['oracle-token']),addHook:false}", hook:'child.verifyBearerAuth', authorization:'Bearer oracle-token', type:'bearer' },
    { name:'basic', plugin:'@fastify/basic-auth', options:"{validate:async (user,pass)=>{if(user !== 'alice' || pass !== 'secret') throw new Error('invalid');}}", hook:'child.basicAuth', authorization:`Basic ${Buffer.from('alice:secret').toString('base64')}`, type:'custom' },
  ])('checks $name enforcement and sibling isolation', async ({plugin,options,hook,authorization,type}) => {
    await mkdir(cache, {recursive:true});
    const root = await mkdtemp(path.join(cache,'auth-oracle-'));
    try {
      await writeFile(path.join(root,'package.json'),'{"type":"module"}');
      await writeFile(path.join(root,'app.js'), `
import Fastify from 'fastify';
import auth from '${plugin}';
export const app=Fastify();
app.register(async child=>{
  await child.register(auth,${options});
  child.get('/private',{onRequest:${hook}},async()=>({ok:true}));
});
app.get('/sibling',async()=>({ok:true}));
`);
      const model = await new FastifyAdapter().scan(root);
      const fixture = await import(pathToFileURL(path.join(root,'app.js')).href);
      try {
        expect((await fixture.app.inject('/private')).statusCode).toBe(401);
        expect((await fixture.app.inject({url:'/private',headers:{authorization}})).statusCode).toBe(200);
        expect((await fixture.app.inject('/sibling')).statusCode).toBe(200);
        expect(model.endpoints.find(e=>e.method==='GET' && e.path==='/private')!.auth.type).toBe(type);
        expect(model.endpoints.find(e=>e.method==='GET' && e.path==='/sibling')!.auth.type).toBe('unknown');
      } finally {await fixture.app.close();}
    } finally {await rm(root,{recursive:true,force:true});}
  });
});
