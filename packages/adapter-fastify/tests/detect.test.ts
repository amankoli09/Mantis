import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter, detectFastify } from '../src/index.js';

describe('Fastify manifest detection', () => {
  it.each(['dependencies','devDependencies'])('detects an explicit %s declaration', async section => {
    const root = await mkdtemp(path.join(os.tmpdir(),'mantis-fastify-detect-'));
    try {
      await writeFile(path.join(root,'package.json'),JSON.stringify({[section]:{fastify:'5.12.8'}}));
      expect(await detectFastify(root)).toBe(true);
      expect(await new FastifyAdapter().detect(root)).toBe(true);
    } finally {await rm(root,{recursive:true,force:true});}
  });
  it('rejects missing, malformed, oversized and unrelated manifests without executing code', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(),'mantis-fastify-detect-'));
    try {
      expect(await detectFastify(root)).toBe(false);
      for (const content of ['{',JSON.stringify({dependencies:{express:'*'}}),' '.repeat(1024*1024+1)]) {
        await writeFile(path.join(root,'package.json'),content);
        expect(await detectFastify(root)).toBe(false);
      }
    } finally {await rm(root,{recursive:true,force:true});}
  });
});
