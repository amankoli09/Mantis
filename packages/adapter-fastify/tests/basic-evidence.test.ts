import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { describe, it, expect } from 'vitest';
import { FastifyAdapter } from '../src/index.js';
async function scan(validate: string, options = '{onRequest:child.basicAuth}', extra = '') {
  const root=await mkdtemp(path.join(os.tmpdir(),'mantis-basic-evidence-'));
  try {
    await writeFile(path.join(root,'app.js'), `import Fastify from 'fastify'; import basic from '@fastify/basic-auth'; const app=Fastify(); app.register(async child=>{ await child.register(basic,{validate:${validate}}); ${extra} child.get('/x',${options},async()=>({ok:true})); });`);
    return (await new FastifyAdapter().scan(root)).endpoints.find(e=>e.path==='/x' && e.method==='GET')!;
  } finally {await rm(root,{recursive:true,force:true});}
}
describe('basic authentication evidence',()=>{
  it('records only the guard provenance without copying credentials',async()=>{
    const route=await scan("async (u,p)=>{if(u !== 'private-name' || p !== 'private-password') throw new Error('bad');}");
    expect(route.auth.type).toBe('custom');
    expect(JSON.stringify(route)).not.toContain('private-name');
    expect(JSON.stringify(route)).not.toContain('private-password');
  });
  it.each([
    'async (u,p)=>{}',
    "async (u,p)=>{if(u !== 'u' && p !== 'p') throw new Error();}",
    "async (u,p)=>{if(u !== 'u' || p !== 'p') return;}",
    "async (u,p)=>{if(u !== 'u' || u !== 'p') throw new Error();}",
    "async (u,p)=>{if(u !== 'u' || p !== 'p') throw new Error(); return true;}",
  ])('leaves unproven validators unknown: %s',async validator=>{
    expect((await scan(validator)).auth.type).toBe('unknown');
  });
  it('leaves substituted decorators and unrelated hooks unknown',async()=>{
    const validator="async (u,p)=>{if(u !== 'u' || p !== 'p') throw new Error();}";
    expect((await scan(validator,'{onRequest:child.basicAuth}','child.basicAuth=fake;')).auth.type).toBe('unknown');
    expect((await scan(validator,'{onRequest:child.otherHook}')).auth.type).toBe('unknown');
  });
});
