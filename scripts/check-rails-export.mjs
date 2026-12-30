import process from 'node:process';
import console from 'node:console';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const dir = mkdtempSync(path.join(os.tmpdir(), 'mantis-rails-'));
function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || String(result.error));
  return result.stdout;
}
try {
  const inventory = path.join(dir, 'routes.json');
  const rows = JSON.parse(run('ruby', ['fixtures/universal/runtime-rails/check.rb']));
  assert.deepEqual(rows.map(r => [r.method, r.path]).sort(), [['GET', '/files/{*path}'], ['GET', '/items/{id}']]);
  writeFileSync(inventory, JSON.stringify(rows));
  const output = path.join(dir, 'openapi.json');
  const cli = 'packages/cli/dist/bin.js';
  run(process.execPath, [cli, 'import-routes', inventory, '--format', 'generic', '--out', output]);
  const spec = JSON.parse(readFileSync(output, 'utf8'));
  assert.equal(spec.paths['/files/{path}'].get.parameters[0]['x-mantis-catch-all'], true);
  const model = JSON.parse(run(process.execPath, [cli, 'scan', '--spec', output, '--json']));
  assert.deepEqual(model.endpoints.map(e => e.id).sort(), ['GET /files/:path*', 'GET /items/:id']);
  console.log('Rails runtime exporter verified.');
} finally { rmSync(dir, { recursive: true, force: true }); }
