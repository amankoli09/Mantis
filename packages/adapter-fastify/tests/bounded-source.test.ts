import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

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
