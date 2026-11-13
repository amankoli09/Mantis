import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scanProject } from '../src/scanner.js';

describe('destructured application parameters', () => {
  it.each([
    ['function setup({ app }) { app.get("/a", handler); }', '/a'],
    ['module.exports = ({ app }) => app.post("/b", handler);', '/b'],
    ['export default ({ app: server }: { app: unknown }) => server.get("/c", handler);', '/c'],
  ])('finds or reports incomplete discovery for %s', async (source, route) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-destructured-'));
    try {
      await fs.writeFile(path.join(root, 'app.ts'), source);
      const model = await scanProject(root);
      expect(model.endpoints.some(endpoint => endpoint.path === route) || model.diagnostics.some(diagnostic =>
        diagnostic.message.includes('routes may be missing') && diagnostic.file?.endsWith('app.ts') && diagnostic.line === 1
      )).toBe(true);
      expect(await scanProject(root)).toEqual(model);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('does not warn for a shadowed or unrelated binding', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-shadow-'));
    try {
      await fs.writeFile(path.join(root, 'app.js'), 'function setup({ app }) { function inner(app) { app.get("/not-the-parameter", handler); } }');
      const model = await scanProject(root);
      expect(model.diagnostics.some(diagnostic => diagnostic.message.includes('destructured app parameter'))).toBe(false);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
