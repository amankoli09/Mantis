import { describe, expect, it } from 'vitest';
import { viewBaseUrl, viewPreflight, viewPreflightError, viewRunSummary } from '../src/tui/views/run.js';
import { stripAnsi, stringWidth } from '../src/tui/width.js';
import { createInitialState } from '../src/tui/state.js';
import { viewExplorer } from '../src/tui/views/explorer.js';

describe('run setup views', () => {
  it('shows startup progress and preserves recovery controls with multiline errors', () => {
    expect(viewPreflight(80, 24, 'http://localhost:3000').join('\n')).toContain('Preparing local API tests');
    const text = viewPreflightError(80, 24, 'http://localhost:3000', 'Process exited\nCommand: npm run dev\n' + 'x'.repeat(1000)).join('\n');
    expect(text).toContain('Command: npm run dev');
    expect(text).toContain('[u] change URL');
    expect(text).not.toContain('blocked by a firewall');
  });
  it('displays the base URL prompt and suggestion provenance', () => {
    const text = viewBaseUrl(100, 28, 'http://localhost:3000', 'src/server.ts:12').map(stripAnsi).join('\n');
    expect(text).toContain('Base URL of your running server:');
    expect(text).toContain('suggested from src/server.ts:12');
  });
  it.each(['refused', 'timeout', 'DNS', 'blocked by host guard'])('displays a bounded preflight failure for %s', (kind) => {
    const lines = viewPreflightError(90, 28, 'http://localhost:3000', kind);
    expect(lines.every((line) => stringWidth(line) <= 90)).toBe(true);
    const text = lines.map(stripAnsi).join('\n');
    expect(text).toContain('Target unreachable');
    expect(text).toContain(kind);
    expect(text).toContain('[r] retry');
    expect(text).toContain('[u] change URL');
  });
  it('shows route counts, grouped skips, cancellation and the session path in the summary', () => {
    const state = {
      width: 90, height: 28,
      run: { phase: 'cancelled', routeIds: ['a', 'b', 'c'], results: {
        a: { status: 'passed' }, b: { status: 'skipped', message: 'write needs --allow-write' },
      }, sessionPath: '.mantis/sessions/123.json', durationMs: 42 },
      data: { model: { endpoints: [], diagnostics: [] } },
    };
    const text = viewRunSummary(state as never).map(stripAnsi).join('\n');
    expect(text).toContain('cancelled');
    expect(text).toContain('1 of 3 routes run');
    expect(text).toContain('write needs --allow-write');
    expect(text).toContain('.mantis/sessions/123.json');
  });
  it('shows the route result and its last redacted response', () => {
    const endpoint = { id: 'GET /ok', method: 'GET', path: '/ok', effect: 'read', confidence: 'confirmed', auth: { type: 'unknown' }, params: [], middleware: [], responses: [], provenance: { filePath: 'a.ts', line: 1, kind: 'literal' } };
    const state = { ...createInitialState(120, 30), screen: 'explorer', selectedRouteId: endpoint.id, data: { model: { endpoints: [endpoint], diagnostics: [] } }, run: {
      phase: 'done', routeIds: [endpoint.id], results: { [endpoint.id]: { status: 'passed', execution: {
        request: { method: 'GET', url: 'http://localhost:3000/ok' }, durationMs: 5,
        response: { status: 200, body: '[REDACTED]', truncated: false },
      } } },
    } };
    const text = viewExplorer(state as never).map(stripAnsi).join('\n');
    expect(text).toContain('✓ GET /ok');
    expect(text).toContain('Last run');
    expect(text).toContain('http://localhost:3000/ok');
    expect(text).toContain('[REDACTED]');
  });
});
