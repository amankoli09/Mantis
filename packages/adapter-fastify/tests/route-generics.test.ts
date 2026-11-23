import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { describe, it, expect } from 'vitest';
import { FastifyAdapter } from '../src/index.js';
describe('Fastify route generic evidence',()=>{
  it('extracts local types without claiming runtime requiredness',async()=>{
    const root=await mkdtemp(path.join(os.tmpdir(),'mantis-generics-'));
    try {
      await writeFile(path.join(root,'app.ts'), `import Fastify from 'fastify'; interface Search { limit?: number; search: string }; type Body = {enabled: boolean}; const app=Fastify(); app.post<{Params:{id:string},Querystring:Search,Body:Body}>('/items/:id', async ()=>{});`);
      const route=(await new FastifyAdapter().scan(root)).endpoints[0]!;
      expect(route.params).toEqual(expect.arrayContaining([
        expect.objectContaining({name:'id',in:'path',type:'string',required:true}),
        expect.objectContaining({name:'limit',in:'query',type:'number',required:'unknown',provenance:expect.objectContaining({kind:'declared'})}),
        expect.objectContaining({name:'search',in:'query',required:'unknown'}),
        expect.objectContaining({name:'enabled',in:'body',type:'boolean',required:'unknown'}),
      ]));
    } finally {await rm(root,{recursive:true,force:true});}
  });
  it('diagnoses unresolved types and preserves schema evidence on disagreement',async()=>{
    const root=await mkdtemp(path.join(os.tmpdir(),'mantis-generics-'));
    try {
      await writeFile(path.join(root,'app.ts'), `import Fastify from 'fastify'; const app=Fastify(); app.get<{Querystring:{limit:string},Body:Missing}>('/x', {schema:{querystring:{type:'object',properties:{limit:{type:'number'}}}}}, async ()=>{});`);
      const model=await new FastifyAdapter().scan(root);
      expect(model.endpoints[0]!.params.find(p=>p.name==='limit')?.type).toBe('number');
      expect(model.diagnostics.some(d=>d.message.includes('conflicts with schema'))).toBe(true);
      expect(model.diagnostics.some(d=>d.message.includes('cannot be statically resolved'))).toBe(true);
    } finally {await rm(root,{recursive:true,force:true});}
  });
});
