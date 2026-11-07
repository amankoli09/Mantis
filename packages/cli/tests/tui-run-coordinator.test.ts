import { describe, expect, it, vi } from 'vitest';
import { runRoutes, summarizeResults, runModelRoutes } from '../src/tui/run-coordinator.js';

describe('TUI route coordinator', () => {
  it('isolates failures and reports each selected route', async () => {
    const runOne = vi.fn().mockResolvedValueOnce({ status: 'passed' }).mockRejectedValueOnce(new Error('broken')).mockResolvedValueOnce({ status: 'finding' });
    const progress = vi.fn();
    await runRoutes(['a', 'b', 'c'], { runOne, progress, signal: new AbortController().signal });
    expect(progress.mock.calls.map((call) => [call[0], call[1].status])).toEqual([['a', 'passed'], ['b', 'error'], ['c', 'finding']]);
  });

  it('does not schedule more routes after cancellation', async () => {
    const controller = new AbortController();
    const runOne = vi.fn(async () => { controller.abort(); return { status: 'passed' as const }; });
    await runRoutes(['a', 'b'], { runOne, progress: vi.fn(), signal: controller.signal });
    expect(runOne).toHaveBeenCalledTimes(1);
  });

  it('bounds cancellation even when an injected runner does not settle', async () => {
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      const progress = vi.fn();
      const running = runRoutes(['a', 'b'], { runOne: () => new Promise(() => {}), progress, signal: controller.signal });
      controller.abort();
      await vi.advanceTimersByTimeAsync(2000);
      await expect(running).resolves.toBeUndefined();
      expect(progress).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('counts route results and groups skip reasons without counting unrun routes', () => {
    expect(summarizeResults({
      a: { status: 'passed' },
      b: { status: 'finding' },
      c: { status: 'error' },
      d: { status: 'skipped', message: 'write needs --allow-write' },
      e: { status: 'skipped', message: 'write needs --allow-write' },
    })).toEqual({ run: 3, passed: 1, findings: 1, errors: 1, skipped: 2, skipReasons: { 'write needs --allow-write': 2 } });
  });

  it('uses the in-process test engine, skips writes and redacts the configured secret', async () => {
    const route = (id: string, method: string, effect: string) => ({
      id, method, path: `/${id}`, effect, confidence: 'confirmed', auth: { type: 'unknown' },
      params: [], middleware: [], responses: [], provenance: { filePath: 'app.js', line: 1, kind: 'literal' },
    });
    const model = { endpoints: [route('read', 'GET', 'read'), route('write', 'POST', 'write')], diagnostics: [] };
    const config = {
      baseUrl: 'http://localhost:3000', allowedEffects: ['read'], skip: [], pathParamSamples: {},
      auth: { header: 'Authorization', value: 'secret-example' },
      limits: { timeoutMs: 1000, maxResponseBytes: 1024, maxRequests: 50, concurrency: 1, retries: 0 },
      allowRemote: false, followRedirects: false, probePaths: [], suppressions: [], public: [],
    };
    const execute = vi.fn(async (request) => ({
      endpointId: request.endpointId, request, durationMs: 5,
      response: { status: 200, statusText: 'OK', headers: {}, body: 'secret-example', truncated: false, byteLength: 14 },
    }));
    const progress = vi.fn();
    await runModelRoutes(model as never, config as never, ['read', 'write'], {
      runner: { execute }, signal: new AbortController().signal, progress,
    });
    expect(execute).toHaveBeenCalled();
    expect(execute.mock.calls.every(([request]) => request.method === 'GET')).toBe(true);
    expect(progress.mock.calls.find(([id]) => id === 'write')?.[1]).toMatchObject({ status: 'skipped', message: 'write needs --allow-write' });
    expect(JSON.stringify(progress.mock.calls)).not.toContain('secret-example');
    expect(JSON.stringify(progress.mock.calls)).toContain('[REDACTED]');
    const readResult = progress.mock.calls.find(([id]) => id === 'read')?.[1];
    expect(readResult?.executions?.length).toBeGreaterThan(0);
    expect(readResult?.executions?.[0].response?.body).toBe('[REDACTED]');
  });

  it('continues after a runner exception and redacts the error message', async () => {
    const endpoint = (id: string) => ({ id, method: 'GET', path: `/${id}`, effect: 'read', confidence: 'confirmed', auth: { type: 'unknown' }, params: [], middleware: [], responses: [], provenance: { filePath: 'app.js', line: 1, kind: 'literal' } });
    const config = { baseUrl: 'http://localhost:3000', allowedEffects: ['read'], skip: [], pathParamSamples: {}, auth: { header: 'Authorization', value: 'secret-example' }, limits: { timeoutMs: 1000, maxResponseBytes: 1024, maxRequests: 50, concurrency: 1, retries: 0 }, allowRemote: false, followRedirects: false, probePaths: ['/unrelated'], suppressions: [], public: [] };
    const execute = vi.fn(async (request) => {
      if (request.endpointId === 'a') throw new Error('secret-example failure');
      return { endpointId: request.endpointId, request, durationMs: 1, response: { status: 200, statusText: 'OK', headers: {}, body: 'ok', truncated: false, byteLength: 2 } };
    });
    const progress = vi.fn();
    await runModelRoutes({ endpoints: [endpoint('a'), endpoint('b')], diagnostics: [] } as never, config as never, ['a', 'b'], { runner: { execute }, signal: new AbortController().signal, progress });
    expect(progress.mock.calls.map(([id, result]) => [id, result.status])).toEqual([['a', 'error'], ['b', 'passed']]);
    expect(JSON.stringify(progress.mock.calls)).not.toContain('secret-example');
    expect(execute.mock.calls.every(([request]) => !request.url.includes('/unrelated'))).toBe(true);
  });
});
