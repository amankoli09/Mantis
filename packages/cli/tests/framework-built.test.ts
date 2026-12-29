import { afterEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const root = path.resolve(__dirname, '../../..');
const cli = path.join(root, 'packages/cli/dist/index.js');
const directories: string[] = [];
async function temp() { const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-built-framework-')); directories.push(dir); return dir; }
afterEach(async () => { await Promise.all(directories.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true }))); });
function run(args: string[], nodeArgs: string[] = []) {
  const env = { ...process.env };
  delete env.VITEST;
  return spawnSync(process.execPath, [...nodeArgs, cli, ...args], { cwd: root, encoding: 'utf8', timeout: 15000, env });
}

describe('built framework selection', () => {
  it('does not evaluate the Fastify chunk for version or Express; a Fastify scan reaches it', async () => {
    const dir = await temp();
    const loader = path.join(dir, 'loader.mjs');
    await fs.writeFile(loader, `export async function load(url, context, nextLoad) {
      const result = await nextLoad(url, context);
      if (result.source && String(result.source).includes('Fastify route discovery is incomplete')) throw new Error('FASTIFY_IMPORT_SENTINEL');
      return result;
    }`);
    const flags = ['--experimental-loader', pathToFileURL(loader).href];
    expect(run(['--version'], flags).status).toBe(0);
    expect(run(['scan', 'fixtures/simple/app'], flags).status).toBe(0);
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { fastify: '*' } }));
    const fastify = run(['scan', dir], flags);
    expect(fastify.status).not.toBe(0);
    expect(fastify.stderr).toContain('FASTIFY_IMPORT_SENTINEL');
  }, 45000);
  it('scans direct Fastify routes and reports incomplete discovery', async () => {
    const dir = await temp();
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { fastify: '*' } }));
    await fs.writeFile(path.join(dir, 'app.js'), "const app = require('fastify')(); app.get('/health', () => {});");
    const result = run(['scan', dir, '--json']);
    expect(result.status).toBe(0);
    const model = JSON.parse(result.stdout);
    expect(model.endpoints.some((endpoint: { id: string }) => endpoint.id === 'GET /health')).toBe(true);
    expect(model.diagnostics.some((diagnostic: { code: string }) => diagnostic.code === 'MT-R005')).toBe(true);
  });
  it('rejects mixed-framework projects with actionable guidance', async () => {
    const dir = await temp();
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { fastify: '*', express: '*' } }));
    const result = run(['scan', dir]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('framework-specific app subfolder');
  });
});
