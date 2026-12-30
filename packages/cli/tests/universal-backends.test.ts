import { describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import http from 'node:http';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import { runCli } from '../src/cli.js';
import { detectProjectFramework, loadProjectAdapter } from '../src/framework.js';

const fixtures = path.resolve('fixtures/universal');

describe('universal backend workflows', () => {
  it.each([
    ['aspnet', ['GET /api/Items', 'GET /api/Items/:id', 'DELETE /api/Items/:id']],
    ['laravel', ['GET /api/items', 'GET /api/items/:id', 'GET /api/widgets', 'GET /api/widgets/:id']],
    ['rails', ['GET /api/items', 'GET /api/items/:id', 'GET /api/health']],
  ] as const)('discovers %s routes from source', async (stack, expected) => {
    const root = path.join(fixtures, stack);
    expect(await detectProjectFramework(root)).toEqual({ status: 'selected', framework: stack });
    const model = await (await loadProjectAdapter(root)).scan(root);
    expect(model.endpoints.map(e => e.id).sort()).toEqual([...expected].sort());
    expect(model.endpoints.every(e => e.provenance.line > 0)).toBe(true);
  });

  it('scans, plans offline and executes a local spec without a source adapter', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-spec-'));
    const spec = path.join(directory, 'openapi.yaml');
    await fs.copyFile(path.join(fixtures, 'openapi.yaml'), spec);
    const requests: string[] = [];
    const server = http.createServer((req, res) => {
      requests.push(req.url ?? '');
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const output: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((...args) => { output.push(args.map(String).join(' ')); });
    try {
      expect(await runCli(['node', 'mantis', 'scan', '--spec', spec, '--json'])).toBe(0);
      expect(JSON.parse(output.join('')).endpoints).toHaveLength(4);
      output.length = 0;
      expect(await runCli(['node', 'mantis', 'test', '--spec', spec, '--base-url', url, '--dry-run', '--json'])).toBe(0);
      expect(JSON.parse(output.join('')).banner.targetUrl).toBe(url);
      expect(JSON.parse(output.join('')).testCases.length).toBeGreaterThan(0);
      expect(requests).toHaveLength(0);
      output.length = 0;
      const code = await runCli(['node', 'mantis', 'test', '--spec', spec, '--base-url', url, '--json']);
      expect([0, 1]).toContain(code);
      expect(requests.some(url => url === '/items')).toBe(true);
      expect(JSON.parse(output.join('')).summary).toBeDefined();
    } finally {
      log.mockRestore();
      await new Promise<void>(resolve => server.close(() => resolve()));
      await fs.rm(directory, { recursive: true, force: true });
    }
  });
});
