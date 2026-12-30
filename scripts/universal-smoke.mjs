import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath, URL } from 'node:url';
import process from 'node:process';
import console from 'node:console';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const cli = fileURLToPath(new URL('../packages/cli/dist/bin.js', import.meta.url));
function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(stdout) : reject(new Error(`CLI exited ${code}: ${stderr}\n${stdout}`)));
  });
}
const spec = 'fixtures/universal/openapi.yaml';
const model = JSON.parse(await run(['scan', '--spec', spec, '--json']));
assert.ok(model.endpoints.some(e => e.id === 'GET /items'));
for (const framework of ['aspnet', 'laravel', 'rails']) {
  const result = JSON.parse(await run(['scan', `fixtures/universal/${framework}`, '--json']));
  assert.equal(result.project.framework, framework);
  assert.ok(result.endpoints.length > 0);
}
const temporary = await mkdtemp(path.join(os.tmpdir(), 'mantis-inventory-'));
try {
  const inventory = path.join(temporary, 'routes.json');
  const output = path.join(temporary, 'routes.openapi.json');
  await writeFile(inventory, JSON.stringify([{ method: 'GET|HEAD', uri: 'api/items/{id?}' }]));
  await run(['import-routes', inventory, '--format', 'laravel', '--out', output]);
  const imported = JSON.parse(await run(['scan', '--spec', output, '--json']));
  assert.equal(imported.endpoints.length, 4);
} finally { await rm(temporary, { recursive: true, force: true }); }
let requests = 0;
const server = createServer((req, res) => {
  requests++;
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ items: [] }));
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
try {
  const base = `http://127.0.0.1:${server.address().port}`;
  await run(['test', '--spec', spec, '--base-url', base, '--dry-run']);
  assert.equal(requests, 0);
  await run(['test', '--spec', spec, '--base-url', base]);
  assert.ok(requests > 0);
} finally {
  await new Promise(resolve => server.close(resolve));
}
console.log('Universal backend smoke checks passed.');
