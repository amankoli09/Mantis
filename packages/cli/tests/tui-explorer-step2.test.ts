import { describe, expect, it } from 'vitest';
import { createInitialState, tuiReducer } from '../src/tui/state.js';
import { viewExplorer } from '../src/tui/views/explorer.js';
import { stripAnsi, stringWidth } from '../src/tui/width.js';
import { readSourceLine } from '../src/tui/data.js';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

describe('Explorer step 2', () => {
  it('navigates past duplicate route IDs and shows the selected route evidence', () => {
    const endpoints = ['first.js', 'second.js', 'third.js'].map((filePath, i) => ({ id: i < 2 ? 'GET /customers' : 'POST /customers', method: i < 2 ? 'GET' : 'POST', path: '/customers', params: [], middleware: [], responses: [], provenance: { filePath, line: 1, kind: 'literal' } }));
    let state = { ...createInitialState(100, 28), screen: 'explorer', selectedRouteId: endpoints[0]!.id, data: { model: { endpoints, diagnostics: [] } } } as never as ReturnType<typeof createInitialState>;
    state = tuiReducer(state, { type: 'NAV_DOWN' });
    expect(viewExplorer(state).map(stripAnsi).join('\n')).toContain('Source: second.js:1:0');
    state = tuiReducer(state, { type: 'NAV_DOWN' });
    expect(state.selectedRouteId).toBe('POST /customers');
    state = tuiReducer(state, { type: 'NAV_UP' });
    expect(viewExplorer(state).map(stripAnsi).join('\n')).toContain('Source: second.js:1:0');
  });
  it('renders a bounded explorer for every supported terminal size', () => {
    for (const [width, height] of [[120, 30], [100, 28], [90, 28], [79, 24]]) {
      const state = { ...createInitialState(width, height), screen: 'explorer' as const };
      const lines = viewExplorer(state);
      expect(lines).toHaveLength(height);
      for (const line of lines) {
        expect(stringWidth(line)).toBeLessThanOrEqual(width);
        expect(stripAnsi(line)).not.toContain('\x1b');
      }
      expect(lines.map(stripAnsi).join('\n')).not.toContain('next step');
    }
  });

  it('starts with an empty route filter and evidence scroll position', () => {
    const state = createInitialState();
    expect(state.filter).toBe('');
    expect(state.evidenceScroll).toBe(0);
    expect(tuiReducer(state, { type: 'SET_FILTER', filter: 'users' }).filter).toBe('users');
  });
  it.each([0, 1, 3])('pluralizes %i Explorer routes', (count) => {
    const endpoints = Array.from({ length: count }, (_, i) => ({ id: `GET /${i}`, method: 'GET', path: `/${i}`, effect: 'read', confidence: 'confirmed', auth: { type: 'unknown' }, params: [], middleware: [], responses: [], provenance: { filePath: 'a.ts', line: 1, kind: 'literal' } }));
    const state = { ...createInitialState(100, 28), data: { model: { endpoints, diagnostics: [] } } };
    expect(viewExplorer(state as never).map(stripAnsi).join('\n')).toContain(`${count} ${count === 1 ? 'route' : 'routes'}`);
  });

  it('ignores source results for a different selected route', () => {
    const state = { ...createInitialState(), selectedRouteId: 'GET /new' };
    const next = tuiReducer(state, { type: 'SOURCE_LOADED', routeId: 'GET /old', file: 'old.ts', line: 1, text: 'stale' });
    expect(next.sourceLines).toEqual({});
  });
  it('ignores source results for an unrelated file or line on the selected route', () => {
    const route = { id: 'GET /x', mountChain: [{ filePath: 'a.ts', line: 2 }] };
    const state = { ...createInitialState(), selectedRouteId: route.id, data: { model: { endpoints: [route] } } };
    for (const [file, line] of [['b.ts', 2], ['a.ts', 3]] as const) {
      expect(tuiReducer(state as never, { type: 'SOURCE_LOADED', routeId: route.id, file, line, text: 'stale' }).sourceLines).toEqual({});
    }
  });
  it('navigates filtered routes, scrolls evidence and accepts matching source lines', () => {
    const endpoints = [{ id: 'GET /users', method: 'GET', path: '/users', mountChain: [{ filePath: 'a.ts', line: 2 }] }, { id: 'POST /users', method: 'POST', path: '/users' }, { id: 'GET /health', method: 'GET', path: '/health' }];
    let state = { ...createInitialState(), screen: 'explorer', data: { model: { endpoints } } } as never as ReturnType<typeof createInitialState>;
    state = tuiReducer(state, { type: 'SET_FILTER', filter: 'users' });
    expect(state.selectedRouteId).toBe('GET /users');
    state = tuiReducer(state, { type: 'SOURCE_LOADED', routeId: 'GET /users', file: 'a.ts', line: 2, text: 'app.use(...)' });
    expect(state.sourceLines['a.ts:2']).toBe('app.use(...)');
    state = tuiReducer(state, { type: 'SCROLL_EVIDENCE', delta: 1 });
    expect(state.evidenceScroll).toBe(1);
    state = tuiReducer(state, { type: 'NAV_DOWN' });
    expect(state.selectedRouteId).toBe('POST /users');
    expect(state.evidenceScroll).toBe(0);
  });
  it('refuses paths outside the project root', async () => {
    expect(await readSourceLine(process.cwd(), '../outside', 1)).toBeUndefined();
    expect(await readSourceLine(process.cwd(), '/etc/passwd', 1)).toBeUndefined();
  });
  it('reads a bounded line and rejects outside symlinks, large and binary files', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-source-'));
    try {
      await fs.writeFile(path.join(root, 'source.ts'), 'first\nsecond\n');
      await fs.symlink('/etc/passwd', path.join(root, 'outside'));
      await fs.writeFile(path.join(root, 'binary'), Buffer.from([0, 1, 2]));
      await fs.writeFile(path.join(root, 'huge'), Buffer.alloc(1024 * 1024 + 1));
      expect(await readSourceLine(root, 'source.ts', 2)).toBe('second');
      expect(await readSourceLine(root, 'outside', 1)).toBeUndefined();
      expect(await readSourceLine(root, 'binary', 1)).toBeUndefined();
      expect(await readSourceLine(root, 'huge', 1)).toBeUndefined();
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
  it('explains missing authentication evidence without claiming a route is unprotected', () => {
    const endpoint = { id: 'POST /users', method: 'POST', path: '/users', effect: 'write', confidence: 'confirmed', auth: { type: 'unknown' }, params: [], middleware: [], responses: [], provenance: { filePath: 'src/用户.ts', line: 4, kind: 'literal' } };
    const state = { ...createInitialState(120, 30), screen: 'explorer', selectedRouteId: endpoint.id, data: { model: { endpoints: [endpoint], diagnostics: [] } } };
    const text = viewExplorer(state as never).map(stripAnsi).join('\n');
    expect(text).toContain('no auth evidence found');
    expect(text).toContain('A proxy or gateway may still protect it.');
    expect(text).not.toMatch(/unprotected|public/i);
  });
  it('shows uncertainty, declared types, three mount levels and unknown fields', () => {
    const endpoint = { id: 'GET /路径🌼', method: 'GET', path: '/路径🌼', effect: 'unknown', confidence: 'uncertain', confidenceReason: 'MT-R003', auth: { type: 'unknown' }, params: [{ in: 'query', name: 'limit', type: 'number', required: 'unknown', provenance: { kind: 'declared' } }], middleware: [], responses: [], mountChain: [{ filePath: 'a.ts', line: 1 }, { filePath: 'b.ts', line: 2 }, { filePath: 'c.ts', line: 3 }], provenance: { filePath: 'src/路径.ts', line: 4, kind: 'declared' } };
    const state = { ...createInitialState(120, 30), screen: 'explorer', selectedRouteId: endpoint.id, data: { model: { endpoints: [endpoint], diagnostics: [{ code: 'MT-R003', file: 'src/路径.ts', message: 'Dynamic path' }] } } };
    const text = viewExplorer(state as never).map(stripAnsi).join('\n');
    for (const value of ['MT-R003', 'This route could not be fully resolved.', 'Dynamic path', 'declared', 'unknown', 'a.ts:1', 'b.ts:2', 'c.ts:3']) expect(text).toContain(value);
    const lines = viewExplorer(state as never).map(stripAnsi);
    const title = lines.findIndex((line) => line.includes('GET /路径🌼'));
    expect(lines[title + 1]).toContain('Uncertain: MT-R003');
    expect(lines[title + 2]).toContain('This route could not be fully resolved.');
    expect(lines[title + 3]).toContain('Reason: Dynamic path');
    expect(text).not.toMatch(/unprotected|public/i);
  });
  it('shows each level of a three-level mount chain', () => {
    const endpoint = { id: 'GET /nested', method: 'GET', path: '/nested', effect: 'read', confidence: 'confirmed', auth: { type: 'bearer' }, params: [], middleware: [], responses: [], mountChain: [{ filePath: 'app.ts', line: 1 }, { filePath: 'api.ts', line: 2 }, { filePath: 'users.ts', line: 3 }], provenance: { filePath: 'users.ts', line: 4, kind: 'literal' } };
    const state = { ...createInitialState(120, 30), selectedRouteId: endpoint.id, data: { model: { endpoints: [endpoint], diagnostics: [] } } };
    const text = viewExplorer(state as never).map(stripAnsi).join('\n');
    for (const location of ['app.ts:1', 'api.ts:2', 'users.ts:3']) expect(text).toContain(location);
    expect(text).not.toMatch(/unprotected|public/i);
  });
  it('shows unknown fields without inventing authentication claims', () => {
    const endpoint = { id: 'GET /unknown', method: 'GET', path: '/unknown', effect: 'unknown', confidence: 'confirmed', auth: { type: 'unknown' }, params: [{ in: 'query', name: 'q', required: 'unknown' }], middleware: [], responses: [], provenance: { filePath: 'a.ts', line: 1, kind: 'literal' } };
    const state = { ...createInitialState(120, 30), selectedRouteId: endpoint.id, data: { model: { endpoints: [endpoint], diagnostics: [] } } };
    const text = viewExplorer(state as never).map(stripAnsi).join('\n');
    expect(text).toContain('Effect: unknown');
    expect(text).toContain('query q: unknown');
    expect(text).toContain('no auth evidence found');
    expect(text).not.toMatch(/unprotected|public/i);
  });
  it.each(['read', 'destructive'])('shows %s route evidence', (effect) => {
    const endpoint = { id: 'GET /x', method: 'GET', path: '/x', effect, confidence: 'confirmed', auth: { type: 'bearer', evidence: { signal: 'jwt middleware' } }, params: [], middleware: [], responses: [], provenance: { filePath: 'a.ts', line: 1, kind: 'literal' } };
    const state = { ...createInitialState(120, 30), screen: 'explorer', selectedRouteId: endpoint.id, data: { model: { endpoints: [endpoint], diagnostics: [] } } };
    const text = viewExplorer(state as never).map(stripAnsi).join('\n');
    expect(text).toContain(`Effect: ${effect}`);
    expect(text).toContain('bearer: jwt middleware');
  });
  it.each([[120, 30], [100, 28], [90, 28]])('renders selected Unicode routes within %ix%i with scroll counts', (width, height) => {
    const endpoints = Array.from({ length: 80 }, (_, i) => ({ id: `GET /花🌼/${i}`, method: 'GET', path: `/花🌼/${i}`, effect: 'read', confidence: 'confirmed', auth: { type: 'bearer' }, params: [], middleware: [], responses: [], provenance: { filePath: 'src/花🌼.ts', line: 1, kind: 'literal' } }));
    const state = { ...createInitialState(width, height), screen: 'explorer', selectedRouteId: endpoints[40]!.id, data: { model: { endpoints, diagnostics: [] } } };
    const lines = viewExplorer(state as never);
    const text = lines.map(stripAnsi).join('\n');
    expect(text).toMatch(/↑ \d+ more/);
    expect(text).toMatch(/↓ \d+ more/);
    const selected = lines.find((line) => line.includes('\x1b[7m'))!;
    expect(selected).toContain('\x1b[27m');
    expect(selected).toContain('🌼');
    for (const line of lines) {
      expect(stringWidth(line)).toBeLessThanOrEqual(width);
      expect(stripAnsi(line)).not.toContain('\x1b');
    }
  });

  it.each([500, 5000])('renders only the visible rows for %i routes', (count) => {
    const endpoints = Array.from({ length: count }, (_, i) => ({ id: `GET /${i}`, method: 'GET', path: `/${i}`, effect: 'read', confidence: 'confirmed', auth: { type: 'bearer' }, params: [], middleware: [], responses: [], provenance: { filePath: 'src/app.ts', line: 1, kind: 'literal' } }));
    const state = { ...createInitialState(120, 30), screen: 'explorer', selectedRouteId: endpoints[Math.floor(count / 2)]!.id, data: { model: { endpoints, diagnostics: [] } } };
    const start = performance.now();
    const next = tuiReducer(state as never, { type: 'NAV_DOWN' });
    const lines = viewExplorer(next);
    const elapsed = performance.now() - start;
    console.log(`Explorer ${count}: ${elapsed.toFixed(3)} ms per keypress to frame`);
    expect(lines).toHaveLength(30);
    expect(lines.map(stripAnsi).join('\n')).toContain('↑');
    if (count === 500) expect(elapsed).toBeLessThan(16);
  });
});
