import { describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import os from 'node:os';
import { promises as fs } from 'node:fs';
import { validateModel } from '@mantis/core';
import { fastifySpike } from '../../../spike/fastify-adapter.js';
import { createInitialState } from '../../cli/src/tui/state.js';
import { viewExplorer } from '../../cli/src/tui/views/explorer.js';
import { generateHtmlReport } from '../../../packages/core/src/report/html-report.js';
import { runCli } from '../../cli/src/cli.js';
import { loadProjectSummary } from '../../cli/src/tui/data.js';

describe('experimental Fastify adapter', () => {
  const fixture = path.resolve('spike/fastify');

  it('detects the Fastify fixture and extracts literal routes into a valid model', async () => {
    expect(await fastifySpike.detect(fixture)).toBe(true);
    const model = await fastifySpike.scan(fixture);
    expect(validateModel(model).success).toBe(true);
    expect(model.project?.framework).toBe('fastify');
    expect(model.endpoints.map(({ method, path: route }) => `${method} ${route}`)).toEqual(['GET /health', 'POST /items']);
  });

  it('does not detect an Express fixture', async () => {
    expect(await fastifySpike.detect(path.resolve('fixtures/simple/app'))).toBe(false);
  });

  it('renders the model in the existing Explorer and HTML generator', async () => {
    const model = await fastifySpike.scan(fixture);
    const state = createInitialState(120, 30);
    state.data = { model, projectName: 'spike', stack: 'Fastify · JavaScript', folder: fixture, routesCount: 2, confirmedCount: 2, uncertainCount: 0, readCount: 0, writeCount: 0, destructiveCount: 0, authFoundCount: 0, authMissingCount: 2, filesCount: 1, scanMs: 1, diagnosticsCount: 0 };
    expect(viewExplorer(state).join('\n')).toContain('GET /health');
    expect(generateHtmlReport(model)).toContain('/items');
  });

  it('renders a synthetic route session using mantis report', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-fastify-spike-'));
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const model = await fastifySpike.scan(fixture);
      const endpointId = model.endpoints[0]!.id;
      const session = { meta: { sessionId: 'synthetic-spike', createdAt: '2026-01-01T00:00:00Z', durationMs: 1, targetBaseUrl: 'http://127.0.0.1:3000', toolVersion: '0.2.0' }, config: { baseUrl: 'http://127.0.0.1:3000', allowedEffects: ['read'], skip: [], pathParamSamples: {}, limits: { timeoutMs: 5000, maxResponseBytes: 1048576, maxRequests: 50, concurrency: 5, retries: 0 }, allowRemote: false, followRedirects: false }, requests: [{ endpointId, durationMs: 1, request: { endpointId, url: 'http://127.0.0.1:3000/health', method: 'GET', headers: {}, effect: 'read' }, response: { status: 200, statusText: 'OK', headers: {}, body: '{}', truncated: false, byteLength: 2 } }], skips: [] };
      const sessionPath = path.join(dir, 'session.json');
      await fs.writeFile(sessionPath, JSON.stringify(session));
      expect(await runCli(['node', 'mantis', 'report', sessionPath])).toBe(0);
      expect(log.mock.calls.flat().join('\n')).toContain('/health');
    } finally { log.mockRestore(); await fs.rm(dir, { recursive: true, force: true }); }
  });

  it('connects the explicitly enabled spike to the scan command and TUI data', async () => {
    const previous = process.env.MANTIS_FASTIFY_SPIKE;
    process.env.MANTIS_FASTIFY_SPIKE = '1';
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      expect(await runCli(['node', 'mantis', 'scan', fixture, '--json'])).toBe(0);
      const output = JSON.parse(log.mock.calls.flat().join('\n'));
      expect(output.project.framework).toBe('fastify');
      expect(output.endpoints.map((route: { path: string }) => route.path)).toEqual(['/health', '/items']);
      const summary = await loadProjectSummary(fixture);
      expect(summary.stack).toBe('Fastify · JavaScript');
      expect(summary.model?.endpoints).toHaveLength(2);
    } finally {
      if (previous === undefined) delete process.env.MANTIS_FASTIFY_SPIKE;
      else process.env.MANTIS_FASTIFY_SPIKE = previous;
      log.mockRestore();
    }
  });
});
