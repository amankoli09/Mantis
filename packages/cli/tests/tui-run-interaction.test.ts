import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { promises as fs } from 'node:fs';

const mocks = vi.hoisted(() => ({
  preflight: vi.fn(async () => ({ ok: true })),
  exportReport: vi.fn(async () => '/project/mantis-report.json'),
  run: vi.fn(async (_model, _config, ids, options) => {
    for (const id of ids) options.progress(id, { status: 'passed', findings: [], executions: [] });
  }),
}));

vi.mock('../src/tui/data.js', () => ({
  loadProjectSummary: async () => ({ projectName: 'fixture', stack: 'Express', folder: '/project', baseUrl: 'http://localhost:3000', model: {
    endpoints: [{ id: 'GET /ok', method: 'GET', path: '/ok', effect: 'read', confidence: 'confirmed', auth: { type: 'unknown' }, params: [], middleware: [], responses: [], provenance: { filePath: 'app.js', line: 1, kind: 'literal' } }], diagnostics: [],
  } }),
  readSourceLine: async () => undefined,
}));
vi.mock('../src/tui/run-project.js', () => ({
  createRunConfig: async () => ({ baseUrl: 'http://localhost:3000', allowedEffects: ['read'], limits: { timeoutMs: 1000 }, allowRemote: false }),
  preflightTarget: mocks.preflight,
  saveRunSession: async () => '/project/.mantis/sessions/test.json',
  combineReports: () => ({ reportVersion: '1.1.0', results: [], findings: [], summary: { total: 1, passed: 1, failed: 0, skipped: 0 } }),
}));
vi.mock('../src/tui/export.js', () => ({ exportRunReport: mocks.exportReport }));
vi.mock('../src/tui/run-coordinator.js', async (importOriginal) => ({ ...(await importOriginal()), runModelRoutes: mocks.run }));
vi.mock('@mantis/runner', () => ({ createTestRunner: () => ({ execute: vi.fn() }), ensureServerRunning: async () => undefined }));

describe('TUI run interaction', () => {
  it('marks a route, runs it in process, shows a summary and exports JSON', async () => {
    const access = vi.spyOn(fs, 'access').mockRejectedValue(Object.assign(new Error('not found'), { code: 'ENOENT' }));
    const input = Object.assign(new EventEmitter(), { setRawMode: vi.fn(), resume: vi.fn(), pause: vi.fn() });
    const chunks: string[] = [];
    const output = Object.assign(new EventEmitter(), { columns: 120, rows: 30, write: (chunk: string) => { chunks.push(chunk); return true; } });
    const originalIn = Object.getOwnPropertyDescriptor(process, 'stdin')!;
    const originalOut = Object.getOwnPropertyDescriptor(process, 'stdout')!;
    Object.defineProperty(process, 'stdin', { configurable: true, value: input });
    Object.defineProperty(process, 'stdout', { configurable: true, value: output });
    try {
      const { launchTui } = await import('../src/tui/index.js');
      const launched = launchTui({ projectPath: '/project' });
      await vi.waitFor(() => expect(chunks.join('')).toContain('fixture'));
      input.emit('data', Buffer.from('\r'));
      input.emit('data', Buffer.from(' '));
      input.emit('data', Buffer.from('R'));
      await vi.waitFor(() => expect(mocks.run.mock.calls[0]?.[2]).toEqual(['GET /ok']));
      expect(mocks.preflight).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(chunks.join('')).toContain('Run summary'));
      input.emit('data', Buffer.from('e'));
      input.emit('data', Buffer.from('j'));
      await vi.waitFor(() => expect(mocks.exportReport).toHaveBeenCalledWith('/project', 'json', expect.any(Object)));
      input.emit('data', Buffer.from('q'));
      await expect(launched).resolves.toBe(0);
      expect(input.setRawMode).toHaveBeenLastCalledWith(false);
    } finally {
      access.mockRestore();
      Object.defineProperty(process, 'stdin', originalIn);
      Object.defineProperty(process, 'stdout', originalOut);
    }
  });
});
