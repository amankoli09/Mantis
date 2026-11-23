import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

describe('Fastify parse failure containment', () => {
  it.each([['malformed', 'const x = ;'], ['truncated', "app.get('/x', async () => {"]])('reports a source location for %s input and scans other files', async (_label, source) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'mantis-fastify-parse-'));
    try {
      await writeFile(path.join(root, 'broken.js'), source);
      await writeFile(path.join(root, 'app.js'), "import Fastify from 'fastify'; const app = Fastify(); app.get('/ok', async () => {});");
      const model = await new FastifyAdapter().scan(root);
      expect(model.endpoints.some(e => e.method === 'GET' && e.path === '/ok')).toBe(true);
      expect(model.diagnostics).toContainEqual(expect.objectContaining({code:'MT-P001',file:expect.stringContaining('broken.js'),line:expect.any(Number)}));
    } finally { await rm(root, {recursive:true,force:true}); }
  });
});

it('reports unreadable directories and continues scanning accessible source', async () => {
  const fs = await import('node:fs');
  const root = await mkdtemp(path.join(os.tmpdir(), 'mantis-fastify-unreadable-'));
  const { mkdir } = await import('node:fs/promises');
  const { vi } = await import('vitest');
  try {
    await mkdir(path.join(root, 'blocked'));
    await writeFile(path.join(root, 'app.js'), "import Fastify from 'fastify'; const app = Fastify(); app.get('/ok', async () => {});");
    const realReaddir = fs.promises.readdir.bind(fs.promises);
    vi.spyOn(fs.promises, 'readdir').mockImplementation((async (target: Parameters<typeof realReaddir>[0], options?: Parameters<typeof realReaddir>[1]) => {
      if (String(target).endsWith(`${path.sep}blocked`)) throw Object.assign(new Error('permission denied'), {code:'EACCES'});
      return realReaddir(target, options as never);
    }) as typeof fs.promises.readdir);
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.some(e => e.method === 'GET' && e.path === '/ok')).toBe(true);
    expect(model.diagnostics).toContainEqual(expect.objectContaining({code:'MT-P001',file:expect.stringContaining('blocked'),line:1}));
  } finally { vi.restoreAllMocks(); await rm(root, {recursive:true,force:true}); }
});

it('reports source discovery exceeding the directory depth bound', async () => {
  const { mkdir } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(os.tmpdir(), 'mantis-fastify-depth-'));
  try {
    let directory = root;
    for (let depth = 0; depth < 66; depth++) { directory = path.join(directory, 'd'); await mkdir(directory); }
    await writeFile(path.join(directory, 'hidden.js'), "import Fastify from 'fastify'; const app=Fastify(); app.get('/hidden',()=>{});");
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints).toEqual([]);
    expect(model.diagnostics.some(d => d.code === 'MT-P001' && d.message.includes('depth'))).toBe(true);
  } finally { await rm(root, {recursive:true,force:true}); }
});

it('reports symbolic links without following their targets', async () => {
  const { symlink } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(os.tmpdir(), 'mantis-fastify-link-'));
  const outside = await mkdtemp(path.join(os.tmpdir(), 'mantis-fastify-outside-'));
  try {
    await writeFile(path.join(outside, 'hidden.js'), "import Fastify from 'fastify'; const app=Fastify(); app.get('/hidden',()=>{});");
    await symlink(outside, path.join(root, 'linked'), 'dir');
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints).toEqual([]);
    expect(model.diagnostics.some(d => d.code === 'MT-R005' && d.message.includes('symbolic link') && d.file?.endsWith('/linked'))).toBe(true);
  } finally { await rm(root,{recursive:true,force:true}); await rm(outside,{recursive:true,force:true}); }
});
