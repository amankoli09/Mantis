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
