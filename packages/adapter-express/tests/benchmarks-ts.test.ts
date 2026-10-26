import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

describe('M4-07 · TypeScript Express Benchmarks', () => {
  const tsBenchmarksDir = path.join(repoRoot, 'benchmarks', 'ts');
  const repos = [
    'realworld',
    'bulletproof-nodejs',
    'geekyants-express-ts',
    'watscho-express-ts',
    'express-generator-typescript',
  ];

  it('contains valid truth.json ground truth for all 5 TypeScript repositories', () => {
    for (const repo of repos) {
      const truthPath = path.join(tsBenchmarksDir, repo, 'truth.json');
      expect(existsSync(truthPath), `Missing truth.json for ${repo}`).toBe(true);

      const raw = readFileSync(truthPath, 'utf8');
      const data = JSON.parse(raw);

      expect(data.name).toBe(repo);
      expect(data.url).toMatch(/^https:\/\/github\.com\//);
      expect(data.commit).toBeDefined();
      expect(Array.isArray(data.endpoints)).toBe(true);
      expect(data.endpoints.length).toBeGreaterThan(0);

      for (const ep of data.endpoints) {
        expect(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']).toContain(ep.method);
        expect(ep.path.startsWith('/')).toBe(true);
      }
    }
  });

  it('documents benchmark results and miss causes in docs/benchmarks-ts.md', () => {
    const docPath = path.join(repoRoot, 'docs', 'benchmarks-ts.md');
    expect(existsSync(docPath)).toBe(true);

    const doc = readFileSync(docPath, 'utf8');
    expect(doc).toContain('TypeScript Express Real-World Benchmarks');
    expect(doc).toContain('realworld');
    expect(doc).toContain('bulletproof-nodejs');
    expect(doc).toContain('geekyants-express-ts');
    expect(doc).toContain('watscho-express-ts');
    expect(doc).toContain('express-generator-typescript');
    expect(doc).toContain('destructured-app-parameter');
    expect(doc).toContain('runtime-helper-constant');
    expect(doc).toContain('pnpm benchmark:ts');
  });
});
