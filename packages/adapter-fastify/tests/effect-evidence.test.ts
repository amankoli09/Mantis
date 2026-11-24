import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { describe, it, expect } from 'vitest';
import { FastifyAdapter } from '../src/index.js';
async function scan(source: string) {
  const root = await mkdtemp(path.join(os.tmpdir(),'mantis-effects-'));
  try { await writeFile(path.join(root,'app.js'), `import Fastify from 'fastify'; ${source}`); return (await new FastifyAdapter().scan(root)).endpoints.find(e => e.method === 'GET')!; }
  finally { await rm(root,{recursive:true,force:true}); }
}
describe('Fastify filesystem effect evidence',()=>{
  it('records proven imports and preserves destructive over write',async()=>{
    const route=await scan(`import fs from 'node:fs'; const app=Fastify(); app.get('/x',()=>{ fs.unlinkSync('x'); fs.writeFileSync('y','z'); });`);
    expect(route.effect).toBe('destructive');
    expect(route.effectEvidence).toMatchObject({signal:'node:fs.unlinkSync'});
  });
  it('recognizes aliased named imports and does not treat unrelated lookalikes as writes',async()=>{
    expect((await scan(`import {writeFile as write} from 'node:fs/promises'; const app=Fastify(); app.get('/x',async()=>{ await write('x','y'); });`)).effect).toBe('write');
    expect((await scan(`const app=Fastify(); const fs={writeFile(){}}; app.get('/x',()=>fs.writeFile());`)).effect).toBe('unknown');
  });
  it('ignores nested callbacks which are not proven to execute',async()=>{
    expect((await scan(`import fs from 'node:fs'; const app=Fastify(); app.get('/x',()=>{ function later(){ fs.unlinkSync('x'); } return later; });`)).effect).toBe('unknown');
  });
});

describe('Fastify database effect evidence', () => {
  it('recognizes write and destructive calls on a directly constructed Prisma client', async () => {
    const written = await scan(`import {PrismaClient} from '@prisma/client'; const db=new PrismaClient(); const app=Fastify(); app.get('/x',async()=>{ await db.user.create({data:{}}); });`);
    expect(written.effect).toBe('write');
    expect(written.effectEvidence?.signal).toBe('@prisma/client.user.create');
    const deleted = await scan(`import {PrismaClient as Client} from '@prisma/client'; const db=new Client(); const app=Fastify(); app.get('/x',async()=>{ await db.user.deleteMany(); });`);
    expect(deleted.effect).toBe('destructive');
  });
  it('keeps lookalike and reassigned clients unknown', async () => {
    expect((await scan(`const db={user:{create(){}}}; const app=Fastify(); app.get('/x',()=>db.user.create());`)).effect).toBe('unknown');
    expect((await scan(`import {PrismaClient} from '@prisma/client'; let db=new PrismaClient(); db=other; const app=Fastify(); app.get('/x',()=>db.user.create());`)).effect).toBe('unknown');
  });
});

describe('Fastify outbound fetch effects', () => {
  it('records literal outbound write and destructive methods', async () => {
    expect((await scan(`const app=Fastify(); app.get('/x',()=>fetch('https://example.test',{method:'POST'}));`)).effect).toBe('write');
    const deleted = await scan(`const app=Fastify(); app.get('/x',()=>fetch('https://example.test',{method:'DELETE'}));`);
    expect(deleted.effect).toBe('destructive');
    expect(deleted.effectEvidence?.signal).toBe('fetch:DELETE');
  });
  it('does not infer from shadowed fetch or dynamic options', async () => {
    expect((await scan(`const fetch=()=>{}; const app=Fastify(); app.get('/x',()=>fetch('/x',{method:'DELETE'}));`)).effect).toBe('unknown');
    expect((await scan(`const app=Fastify(); app.get('/x',()=>fetch('/x',{method:verb}));`)).effect).toBe('unknown');
    expect((await scan(`const app=Fastify(); app.get('/x',()=>fetch('/x',{method:'DELETE',...options}));`)).effect).toBe('unknown');
  });
});
