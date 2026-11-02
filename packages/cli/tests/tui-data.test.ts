import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProjectSummary } from '../src/tui/data.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURES_DIR = path.resolve(__dirname, '../../../fixtures');

describe('TUI Project Data Loading', () => {
  it('extracts real project metrics for fixtures/simple without executing code', async () => {
    const simpleDir = path.join(FIXTURES_DIR, 'simple');
    const summary = await loadProjectSummary(simpleDir);

    expect(summary.folder).toBe(simpleDir);
    expect(summary.routesCount).toBeGreaterThan(0);
    expect(summary.confirmedCount).toBeGreaterThan(0);
    expect(summary.filesCount).toBeGreaterThanOrEqual(1);
    expect(summary.scanMs).toBeGreaterThanOrEqual(0);
    expect(summary.stack).toContain('Express');
    expect(summary.scanError).toBeUndefined();
  });

  it('handles empty folder gracefully without crashing', async () => {
    const summary = await loadProjectSummary(path.join(FIXTURES_DIR, 'non-existent-dir'));
    expect(summary.routesCount).toBe(0);
    expect(summary.stack).toBe('Express · JavaScript');
  });
});

