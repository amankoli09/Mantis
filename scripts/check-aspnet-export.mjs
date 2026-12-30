import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import console from 'node:console';
import assert from 'node:assert/strict';

const dir = mkdtempSync(path.join(os.tmpdir(), 'mantis-aspnet-'));
const project = 'fixtures/universal/runtime-aspnet/RuntimeExport.csproj';
function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || String(result.error));
  return result.stdout;
}
try {
  run('dotnet', ['build', project, '--source', dir]);
  const inventory = path.join(dir, 'routes.json');
  run('dotnet', ['run', '--project', project, '--no-build', '--', inventory]);
  const rows = JSON.parse(readFileSync(inventory, 'utf8'));
  assert.deepEqual(rows.map(r => [r.method, r.path]).sort(), [['GET', '/files/{*path}'], ['GET', '/items/{id}'], ['POST', '/items']]);
  const output = path.join(dir, 'openapi.json');
  const cli = 'packages/cli/dist/bin.js';
  run(process.execPath, [cli, 'import-routes', inventory, '--format', 'generic', '--out', output]);
  const model = JSON.parse(run(process.execPath, [cli, 'scan', '--spec', output, '--json']));
  assert.deepEqual(model.endpoints.map(e => e.id).sort(), ['GET /files/:path*', 'GET /items/:id', 'POST /items']);
  console.log('ASP.NET runtime exporter verified.');
} finally { rmSync(dir, { recursive: true, force: true }); }
