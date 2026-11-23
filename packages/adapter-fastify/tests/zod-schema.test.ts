import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { describe, it, expect } from 'vitest';
import { FastifyAdapter } from '../src/index.js';
async function scan(schema: string, importLine = "import {z} from 'zod';") {
  const root=await mkdtemp(path.join(os.tmpdir(),'mantis-fastify-zod-'));
  try {
    await writeFile(path.join(root,'app.ts'), `import Fastify from 'fastify'; ${importLine} const app=Fastify(); app.post('/x',{schema:{body:${schema}}},async()=>{});`);
    return await new FastifyAdapter().scan(root);
  } finally {await rm(root,{recursive:true,force:true});}
}
describe('Fastify Zod schema evidence',()=>{
  it('retains declared primitive constraints without claiming a configured compiler',async()=>{
    const model=await scan("z.object({name:z.string().min(2),age:z.number().int().min(0).optional(), enabled:z.boolean()})");
    const route=model.endpoints[0]!;
    expect(route.params).toEqual(expect.arrayContaining([
      expect.objectContaining({name:'name',type:'string',required:true,schema:{type:'string',minLength:2}}),
      expect.objectContaining({name:'age',type:'integer',required:false,schema:{type:'integer',minimum:0}}),
      expect.objectContaining({name:'enabled',type:'boolean',required:true}),
    ]));
    expect(model.diagnostics.some(d=>d.message.includes('compiler scope has not been verified'))).toBe(true);
  });
  it.each([
    "z.object({name:z.string().transform(x => { throw new Error('must not execute'); })})",
    "z.object({name:z.string().refine(x => false)})",
    "z.object({name:unknownFactory()})",
  ])('does not evaluate unsupported expressions: %s',async schema=>{
    const model=await scan(schema);
    expect(model.endpoints[0]!.params).toEqual([]);
    expect(model.diagnostics.some(d=>d.message.includes('cannot be resolved without executing'))).toBe(true);
  });
  it('does not trust lookalike or type-only imports',async()=>{
    expect((await scan("z.object({name:z.string()})", "const z={object(){},string(){}};")).endpoints[0]!.params).toEqual([]);
    expect((await scan("z.object({name:z.string()})", "import type {z} from 'zod';")).endpoints[0]!.params).toEqual([]);
  });
});
