import { describe, expect, it } from 'vitest';
import { performance } from 'node:perf_hooks';
import { createInitialState, tuiReducer } from '../src/tui/state.js';
import { runRoutes, type RouteRunResult } from '../src/tui/run-coordinator.js';
import { viewExplorer } from '../src/tui/views/explorer.js';

describe('TUI run performance', () => {
  it.each([500, 5000])('runs %i fake routes and measures batched frames', async (count) => {
    const endpoints = Array.from({ length: count }, (_, i) => ({ id: `GET /${i}`, method: 'GET', path: `/${i}`, effect: 'read', confidence: 'confirmed', auth: { type: 'unknown' }, params: [], middleware: [], responses: [], provenance: { filePath: 'app.js', line: 1, kind: 'literal' } }));
    const ids = endpoints.map((endpoint) => endpoint.id);
    let state = { ...createInitialState(120, 30), screen: 'explorer', selectedRouteId: ids[0], data: { model: { endpoints, diagnostics: [] } } } as never as ReturnType<typeof createInitialState>;
    state = tuiReducer(state, { type: 'RUN_PREFLIGHT', routeIds: ids });
    state = tuiReducer(state, { type: 'RUN_STARTED' });
    let batch: Record<string, RouteRunResult> = {};
    let frames = 0;
    let frameMs = 0;
    const startCpu = process.cpuUsage();
    const start = performance.now();
    await runRoutes(ids, {
      signal: new AbortController().signal,
      runOne: async () => ({ status: 'passed' }),
      progress: (id, result) => {
        batch[id] = result;
        if (Object.keys(batch).length === 100 || id === ids[ids.length - 1]) {
          const frameStart = performance.now();
          state = tuiReducer(state, { type: 'RUN_BATCH', results: batch });
          viewExplorer(state);
          frameMs += performance.now() - frameStart;
          frames++;
          batch = {};
        }
      },
    });
    const elapsed = performance.now() - start;
    const cpu = process.cpuUsage(startCpu);
    const cpuMs = (cpu.user + cpu.system) / 1000;
    console.log(`TUI fake run ${count}: ${elapsed.toFixed(2)} ms elapsed, ${cpuMs.toFixed(2)} ms CPU, ${(frameMs / frames).toFixed(2)} ms/frame (${frames} frames)`);
    expect(Object.keys(state.run.results)).toHaveLength(count);
    if (count === 500) expect(frameMs / frames).toBeLessThan(16);
  });
});
