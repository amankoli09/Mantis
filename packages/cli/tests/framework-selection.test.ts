import { afterEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { detectProjectFramework, loadProjectAdapter } from '../src/framework.js';

const directories: string[] = [];
async function fixture(dependencies: Record<string, string> = {}, source?: string) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-framework-'));
  directories.push(root);
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies }));
  if (source) await fs.writeFile(path.join(root, 'app.js'), source);
  return root;
}
afterEach(async () => { await Promise.all(directories.splice(0).map(root => fs.rm(root, { recursive: true, force: true }))); vi.restoreAllMocks(); });

describe('framework selection', () => {
  it.each(['express', 'fastify'] as const)('detects %s from package dependencies', async framework => {
    expect(await detectProjectFramework(await fixture({ [framework]: '*' }))).toMatchObject({ status: 'selected', framework });
  });
  it.each([
    [{ hono: '*' }, 'hono'],
    [{ koa: '*', '@koa/router': '*' }, 'koa'],
    [{ next: '*' }, 'nextjs'],
    [{ fastapi: '*' }, 'fastapi'],
    [{ flask: '*' }, 'flask'],
  ] as const)('detects and loads %s', async (dependencies, framework) => {
    const root = await fixture(dependencies);
    expect(await detectProjectFramework(root)).toMatchObject({ status: 'selected', framework });
    expect((await loadProjectAdapter(root)).name).toBe(`adapter-${framework}` === 'adapter-nextjs' ? 'adapter-nextjs' : `adapter-${framework}`);
  });
  it('refuses a mixed project and gives subfolder guidance', async () => {
    const root = await fixture({ express: '*', fastify: '*' });
    await expect(loadProjectAdapter(root)).rejects.toThrow('framework-specific app subfolder');
  });
  it('reports unsupported projects without guessing', async () => {
    expect(await detectProjectFramework(await fixture())).toMatchObject({ status: 'not-found' });
  });
  it('reads entry imports while ignoring comments and string contents', async () => {
    const root = await fixture({}, "// require('express')\nconst text = \"require('express')\";\nimport Fastify from 'fastify';");
    expect(await detectProjectFramework(root)).toMatchObject({ status: 'selected', framework: 'fastify' });
  });
  it('does not detect a framework mentioned only in an entry comment or string', async () => {
    const root = await fixture({}, "// require('express')\nconst message = \"require('fastify')\";");
    expect(await detectProjectFramework(root)).toMatchObject({ status: 'not-found' });
  });
  it('detects a source-only CommonJS Fastify entry', async () => {
    expect(await detectProjectFramework(await fixture({}, "const app = require('fastify')();"))).toMatchObject({ status: 'selected', framework: 'fastify' });
  });
  it('detects frameworks in development dependencies', async () => {
    const root = await fixture();
    await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ devDependencies: { fastify: '*' } }));
    expect(await detectProjectFramework(root)).toMatchObject({ status: 'selected', framework: 'fastify' });
  });
  it('does not inherit a monorepo root dependency when scanning an app subfolder', async () => {
    const root = await fixture({ express: '*', fastify: '*' });
    const app = path.join(root, 'backend');
    await fs.mkdir(app);
    await fs.writeFile(path.join(app, 'package.json'), JSON.stringify({ dependencies: { fastify: '*' } }));
    expect(await detectProjectFramework(app)).toMatchObject({ status: 'selected', framework: 'fastify' });
  });
  it('loads Express without importing the Fastify adapter', async () => {
    vi.doMock('@mantis/adapter-fastify', () => { throw new Error('Fastify must remain unloaded'); });
    try {
      const adapter = await loadProjectAdapter(await fixture({ express: '*' }));
      expect(adapter.name).toBe('adapter-express');
    } finally { vi.doUnmock('@mantis/adapter-fastify'); }
  });
  it('scans direct Fastify routes and warns that discovery may be incomplete', async () => {
    const root = await fixture({ fastify: '*' }, "const app = require('fastify')(); app.get('/health', () => {});");
    const adapter = await loadProjectAdapter(root);
    expect(adapter.name).toBe('adapter-fastify');
    const model = await adapter.scan(root);
    expect(model.endpoints.some(endpoint => endpoint.id === 'GET /health')).toBe(true);
    expect(model.diagnostics.some(diagnostic => diagnostic.code === 'MT-R005')).toBe(true);
  });
  it('detects and loads NestJS adapter from package dependencies', async () => {
    const root = await fixture({ '@nestjs/core': '*', '@nestjs/common': '*' });
    const adapter = await loadProjectAdapter(root);
    expect(adapter.name).toBe('adapter-nestjs');
  });
  it('detects a source-only TypeScript NestJS entry', async () => {
    const root = await fixture({}, "import { Controller, Get } from '@nestjs/common'; @Controller('api') export class AppController {}");
    const adapter = await loadProjectAdapter(root);
    expect(adapter.name).toBe('adapter-nestjs');
  });
});
