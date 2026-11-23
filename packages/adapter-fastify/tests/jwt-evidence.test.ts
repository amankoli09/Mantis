import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { describe, it, expect } from 'vitest';
import { FastifyAdapter } from '../src/index.js';
async function scan(hook: string, registration = "app.register(jwt, {secret:'fixture'});", extra = '') {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mantis-jwt-evidence-'));
  try {
    await writeFile(path.join(root, 'app.js'), `import Fastify from 'fastify'; import jwt from '@fastify/jwt'; const app=Fastify(); ${registration} ${extra} app.get('/x', {onRequest:${hook}}, async()=>({ok:true}));`);
    return (await new FastifyAdapter().scan(root)).endpoints.find(e=>e.method==='GET')!.auth;
  } finally { await rm(root,{recursive:true,force:true}); }
}
describe('JWT enforcement evidence',()=>{
  it('requires an awaited verifier in the installed plugin scope',async()=>{
    expect((await scan('async req => { await req.jwtVerify(); }')).type).toBe('bearer');
    expect((await scan('async req => { await req.jwtVerify(); }','')).type).toBe('unknown');
  });
  it.each([
    'async req => { req.jwtVerify(); }',
    'async req => { try { await req.jwtVerify(); } catch {} }',
    'async req => { if (enabled) await req.jwtVerify(); }',
    'async req => { req = fake; await req.jwtVerify(); }',
    'async req => { return true; }',
  ])('does not claim enforcement for %s',async hook=>{
    expect((await scan(hook)).type).toBe('unknown');
  });
  it('does not use conditional registrations or a replacement verifier',async()=>{
    expect((await scan('async req => { await req.jwtVerify(); }',"if(enabled) app.register(jwt,{secret:'fixture'});")).type).toBe('unknown');
    expect((await scan('async req => { await req.jwtVerify(); }',undefined,"app.decorateRequest('jwtVerify',fake);")).type).toBe('unknown');
    expect((await scan('async req => { await req.jwtVerify(); }',undefined,"app.addHook('onRequest', async req => { req.jwtVerify = async () => true; });")).type).toBe('unknown');
  });
});
