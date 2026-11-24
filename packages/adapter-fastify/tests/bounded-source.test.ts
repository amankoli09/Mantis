import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';
import { scanFastify } from '../src/scanner.js';

describe('Fastify input bounds', () => {
  it('reports an oversized source and continues scanning other files', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-fastify-bounds-'));
    try {
      await writeFile(path.join(root, 'large.js'), ' '.repeat(1024 * 1024 + 1));
      await writeFile(path.join(root, 'app.js'), "import Fastify from 'fastify'; const app = Fastify(); app.get('/ok', () => {});");
      const model = await new FastifyAdapter().scan(root);
      expect(model.endpoints.some((endpoint) => endpoint.path === '/ok')).toBe(true);
      expect(model.diagnostics.some((diagnostic) => diagnostic.code === 'MT-P001' && diagnostic.message.includes('too large'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

it('reports a source-located diagnostic when a file exceeds the AST budget', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mantis-fastify-ast-budget-'));
  try {
    const source = Array.from({length: 26000}, (_, i) => `const v${i}=${i};`).join('\n');
    await writeFile(path.join(root, 'large.js'), source);
    await writeFile(path.join(root, 'app.js'), "import Fastify from 'fastify'; const app = Fastify(); app.get('/ok', () => {});");
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.some(e => e.path === '/ok')).toBe(true);
    expect(model.diagnostics).toContainEqual(expect.objectContaining({code:'MT-P001',file:expect.stringContaining('large.js'),line:expect.any(Number),message:expect.stringContaining('AST node budget')}));
  } finally { await rm(root, {recursive:true,force:true}); }
});

it('enforces deterministic project file and source budgets before parsing excess files', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mantis-fastify-project-budget-'));
  try {
    await writeFile(path.join(root, 'a.js'), "import Fastify from 'fastify'; const app=Fastify(); app.get('/a',()=>{});");
    await writeFile(path.join(root, 'b.js'), "import Fastify from 'fastify'; const app=Fastify(); app.get('/b',()=>{});");
    const model = await scanFastify(root, {maxFiles: 1, maxSourceBytes: 1024 * 1024});
    expect(model.endpoints.map(endpoint => endpoint.path)).toContain('/a');
    expect(model.endpoints.map(endpoint => endpoint.path)).not.toContain('/b');
    expect(model.diagnostics).toContainEqual(expect.objectContaining({code:'MT-P001',message:expect.stringContaining('project file budget')}));
  } finally { await rm(root, {recursive:true,force:true}); }
});

it('stops at a wall-clock deadline without discarding already parsed files', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mantis-fastify-deadline-'));
  try {
    await writeFile(path.join(root, 'a.js'), "import Fastify from 'fastify'; const app=Fastify(); app.get('/a',()=>{});");
    await writeFile(path.join(root, 'b.js'), "import Fastify from 'fastify'; const app=Fastify(); app.get('/b',()=>{});");
    let tick = 0;
    const model = await scanFastify(root, {deadlineMs: 1, now: () => ++tick});
    expect(model.endpoints.map(endpoint => endpoint.path)).toContain('/a');
    expect(model.endpoints.map(endpoint => endpoint.path)).not.toContain('/b');
    expect(model.diagnostics).toContainEqual(expect.objectContaining({code:'MT-P001',message:expect.stringContaining('wall-clock deadline')}));
  } finally { await rm(root, {recursive:true,force:true}); }
});

it('enforces the cumulative project source budget', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mantis-fastify-source-budget-'));
  try {
    await writeFile(path.join(root, 'app.js'), "import Fastify from 'fastify'; const app=Fastify(); app.get('/x',()=>{});");
    const model = await scanFastify(root, {maxSourceBytes: 1});
    expect(model.endpoints).toEqual([]);
    expect(model.diagnostics).toContainEqual(expect.objectContaining({code:'MT-P001',message:expect.stringContaining('project source budget')}));
  } finally { await rm(root, {recursive:true,force:true}); }
});
