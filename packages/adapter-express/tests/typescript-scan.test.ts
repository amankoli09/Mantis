import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanProject } from '../src/scanner.js';
import { walkProjectFiles } from '../src/file-walker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const tsBasicPath = path.resolve(__dirname, '../../../fixtures/ts-basic/app');

describe('M4-01 & M4-02: TypeScript Scanning & Resolution', () => {
  it('walkProjectFiles excludes .d.ts and outDir (dist/)', async () => {
    const { files } = await walkProjectFiles(tsBasicPath);

    // Should include src/app.ts and src/types.ts
    expect(files).toContain('src/app.ts');
    expect(files).toContain('src/types.ts');

    // Must NOT include .d.ts files
    expect(files.some((f) => f.endsWith('.d.ts'))).toBe(false);

    // Must NOT include compiled outDir files
    expect(files.some((f) => f.startsWith('dist/'))).toBe(false);
  });

  it('scans TypeScript Express project and extracts routes without crashing or duplicates', async () => {
    const model = await scanProject(tsBasicPath);

    expect(model.project?.name).toBe('ts-basic');
    expect(model.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);

    const routeIds = model.endpoints.map((e) => e.id);
    expect(routeIds).toContain('GET /health');
    expect(routeIds).toContain('GET /users');
    expect(routeIds).toContain('GET /users/:id');
    expect(routeIds).toContain('POST /users');
    expect(routeIds).toContain('DELETE /users/:id');

    // Crucial: Ensure compiled duplicate route from dist/ was NOT extracted!
    expect(routeIds).not.toContain('GET /compiled-duplicate-route');
  });
});
