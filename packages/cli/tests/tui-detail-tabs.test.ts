import { describe, expect, it } from 'vitest';
import { createInitialState, tuiReducer } from '../src/tui/state.js';
import { viewExplorer } from '../src/tui/views/explorer.js';
import { stripAnsi, stringWidth } from '../src/tui/width.js';

describe('route detail navigation', () => {
  const endpoint = {
    id: 'GET /items/:id', method: 'GET', path: '/items/:id', effect: 'read', confidence: 'confirmed',
    auth: { type: 'bearer' }, params: [{ name: 'id', in: 'path', required: true }],
    responses: [], middleware: [], provenance: { filePath: 'src/items.ts', line: 5 },
  };
  const initial = {
    ...createInitialState(100, 28), screen: 'explorer', selectedRouteId: endpoint.id,
    data: { model: { endpoints: [endpoint], diagnostics: [] } },
  } as never as ReturnType<typeof createInitialState>;
  const text = (state: typeof initial) => viewExplorer(state, { noColor: true }).map(stripAnsi).join('\n');
  it('cycles tabs, resets scrolling and shows relevant details', () => {
    const request = tuiReducer({ ...initial, evidenceScroll: 4 }, { type: 'DETAIL_TAB', delta: 1 });
    expect(request.evidenceScroll).toBe(0);
    expect(text(request)).toContain('[Request]');
    expect(text(request)).toContain('path id');
    const evidence = tuiReducer(request, { type: 'DETAIL_TAB', delta: 1 });
    expect(text(evidence)).toContain('src/items.ts:5');
    const results = tuiReducer(evidence, { type: 'DETAIL_TAB', delta: 1 });
    expect(text(results)).toContain('No result yet');
    expect(tuiReducer(results, { type: 'DETAIL_TAB', delta: 1 }).detailTab).toBe(0);
    expect(tuiReducer(initial, { type: 'DETAIL_TAB', delta: -1 }).detailTab).toBe(3);
  });
  it('keeps help and no-color rendering within terminal bounds', () => {
    const help = tuiReducer(initial, { type: 'TOGGLE_HELP' });
    expect(text(help)).toContain('Keyboard shortcuts');
    for (const line of viewExplorer(help, { noColor: true })) {
      expect(line).not.toContain('\x1b');
      expect(stringWidth(line)).toBeLessThanOrEqual(100);
    }
  });
});
