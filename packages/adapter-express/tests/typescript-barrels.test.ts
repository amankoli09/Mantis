import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanProject } from '../src/scanner.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const tsBarrelsPath = path.resolve(__dirname, '../../../fixtures/ts-router-barrels/app');

describe('M4-02: TypeScript Module Resolution & Barrels', () => {
  it('resolves path aliases and barrel re-exports without losing route prefixes', async () => {
    const model = await scanProject(tsBarrelsPath);

    expect(model.project?.name).toBe('ts-router-barrels');
    expect(model.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);

    const routeIds = model.endpoints.map((e) => e.id);
    expect(routeIds).toContain('GET /users');
    expect(routeIds).toContain('GET /users/:id');
    expect(routeIds).toContain('GET /items');
    expect(routeIds).toContain('POST /items');

    // Confirm mount chain records the router mount properly
    const usersGet = model.endpoints.find((e) => e.id === 'GET /users');
    expect(usersGet).toBeDefined();
    expect(usersGet?.mountChain?.length).toBeGreaterThan(0);
  });
});
