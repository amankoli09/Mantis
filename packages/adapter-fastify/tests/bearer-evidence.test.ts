import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { describe, it, expect } from 'vitest';
import { FastifyAdapter } from '../src/index.js';
async function scan(registration: string, options = '{onRequest:app.verifyBearerAuth}', prelude = "import bearer from '@fastify/bearer-auth';") {
  const root=await mkdtemp(path.join(os.tmpdir(),'mantis-bearer-evidence-'));
  try {await writeFile(path.join(root,'app.js'), `import Fastify from 'fastify'; ${prelude} const app=Fastify(); async function setup(){ ${registration} app.get('/x', ${options}, async()=>({ok:true})); } app.register(async child=>{ ${registration.replaceAll('app.', 'child.')} child.get('/y', ${options.replaceAll('app.', 'child.')}, async()=>({ok:true})); });`);return (await new FastifyAdapter().scan(root)).endpoints.find(e=>e.path==='/y' && e.method==='GET')!.auth.type;}
  finally {await rm(root,{recursive:true,force:true});}
}
describe('bearer authentication evidence',()=>{
  const valid="await app.register(bearer,{keys:new Set(['fixture-token']),addHook:false});";
  it('recognizes verified plugin registration and a route-scoped hook',async()=>{ expect(await scan(valid)).toBe('bearer'); });
  it('leaves custom verifiers, shadowed Set, unawaited plugin setup and wrong hook unknown',async()=>{
    expect(await scan("await app.register(bearer,{keys:new Set(['fixture-token']),addHook:false,auth:()=>true});")).toBe('unknown');
    expect(await scan(valid,undefined,"import bearer from '@fastify/bearer-auth'; const Set = class {}; ")).toBe('unknown');
    expect(await scan("app.register(bearer,{keys:new Set(['fixture-token']),addHook:false});")).toBe('unknown');
    expect(await scan(valid,'{onRequest:app.fakeAuth}')).toBe('unknown');
  });
  it('ignores conditional setup and a substituted decorator',async()=>{
    expect(await scan("if(enabled) await app.register(bearer,{keys:new Set(['fixture-token']),addHook:false});")).toBe('unknown');
    expect(await scan(valid+" app.verifyBearerAuth = fake;")).toBe('unknown');
  });
});
