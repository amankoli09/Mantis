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

  it('composes literal Minimal API groups and preserves source and auth evidence', async () => {
    const root = path.join(fixtures, 'runtime-aspnet');
    const model = await (await loadProjectAdapter(root)).scan(root);
    expect(model.endpoints.map(endpoint => endpoint.id).sort()).toEqual([
      'GET /admin/reports',
      'GET /api/ops/health',
      'GET /api/ops/reports',
      'GET /api/tenants/:tenantId/items',
      'GET /api/tenants/:tenantId/items/:itemId',
      'GET /files/:path*',
      'GET /items/:id',
      'POST /items',
      'POST /v2/items',
    ]);
    expect(model.diagnostics).toEqual([]);
    expect(model.endpoints.find(endpoint => endpoint.path.endsWith('/items/:itemId'))).toMatchObject({
      auth: { type: 'none' },
      params: [
        { name: 'tenantId', in: 'path', required: true },
        { name: 'itemId', in: 'path', required: true },
      ],
      provenance: { kind: 'literal', filePath: 'fixtures/universal/runtime-aspnet/Program.cs', line: 10 },
      confidence: 'confirmed',
    });
    expect(model.endpoints.find(endpoint => endpoint.path.endsWith('/:tenantId/items'))?.auth.type).toBe('custom');
  });

  it('retains lexical group bindings and diagnoses unresolved prefixes', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-aspnet-groups-'));
    try {
      await fs.writeFile(path.join(root, 'Test.csproj'), '<Project Sdk="Microsoft.NET.Sdk.Web" />');
      await fs.writeFile(path.join(root, 'Program.cs'), [
        'var app = builder.Build();',
        '{ var group = app.MapGroup("/one"); var alias = group; alias.MapGet("/known", () => ""); }',
        '{ var group = app.MapGroup("/two"); group.MapPost("/known", () => ""); }',
        'var dynamicGroup = app.MapGroup(prefix);',
        'var aliasOfDynamic = dynamicGroup.WithTags("example");',
        'aliasOfDynamic.MapGet("/unknown", () => "");',
        'app.MapGroup("/nested").MapGroup(prefix).MapGet("/unknown", () => "");',
        'var changed = app.MapGroup("/old");',
        'changed = app.MapGroup("/new");',
        'changed.MapGet("/unknown", () => "");',
        'void Register(RouteGroupBuilder group, string name) { group.MapGet("/unknown", () => ""); }',
        'app.MapGet("/root", () => "");',
      ].join('\n'));
      const model = await (await loadProjectAdapter(root)).scan(root);
      expect(model.endpoints.map(endpoint => endpoint.id).sort()).toEqual([
        'GET /one/known', 'GET /root', 'POST /two/known',
      ]);
      expect(model.diagnostics.filter(diagnostic => diagnostic.code === 'MT-R003').map(d => d.line))
        .toEqual([6, 7, 10, 11]);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('diagnoses unresolved helper calls and skips uncalled registration methods', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-aspnet-registration-'));
    try {
      await fs.writeFile(path.join(root, 'Test.csproj'), '<Project Sdk="Microsoft.NET.Sdk.Web" />');
      await fs.writeFile(path.join(root, 'Program.cs'), [
        'var app = builder.Build();',
        'var prefix = "/mutable";',
        'Register(app.MapGroup(prefix));',
        'Register(app.MapGroup("/known"));',
        'void Register(RouteGroupBuilder group) {',
        '  group.MapGet("/items", () => "");',
        '  Register(group);',
        '}',
        'void Unused(RouteGroupBuilder group) { group.MapGet("/unused", () => ""); }',
        'const string Partial = "/v1";',
        'app.MapGroup(Partial + Settings.Prefix).MapGet("/unknown", () => "");',
        'const string S0 = "/a";',
        ...Array.from({ length: 24 }, (_, i) => `const string S${i + 1} = S${i} + S${i};`),
        'app.MapGroup(S24).MapGet("/oversized", () => "");',
      ].join('\n'));
      const model = await (await loadProjectAdapter(root)).scan(root);
      expect(model.endpoints.map(endpoint => endpoint.id)).toEqual(['GET /known/items']);
      expect(model.diagnostics.map(diagnostic => [diagnostic.code, diagnostic.line]))
        .toEqual([['MT-R003', 3], ['MT-R003', 7], ['MT-R003', 11], ['MT-R003', 37]]);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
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
