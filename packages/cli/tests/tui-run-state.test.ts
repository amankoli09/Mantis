import { describe, expect, it } from 'vitest';
import { createInitialState, tuiReducer, type AppState } from '../src/tui/state.js';

describe('TUI run state', () => {
  it('marks and unmarks the selected route', () => {
    let state: AppState = { ...createInitialState(), selectedRouteId: 'GET /users' };
    state = tuiReducer(state, { type: 'TOGGLE_ROUTE_MARK' });
    expect(state.markedRouteIds).toEqual(['GET /users']);
    state = tuiReducer(state, { type: 'TOGGLE_ROUTE_MARK' });
    expect(state.markedRouteIds).toEqual([]);
  });

  it('tracks preflight, running, cancellation and completion', () => {
    let state = createInitialState();
    state = tuiReducer(state, { type: 'RUN_PREFLIGHT', routeIds: ['GET /users'] });
    expect(state.run.phase).toBe('preflight');
    state = tuiReducer(state, { type: 'RUN_STARTED' });
    expect(state.run.phase).toBe('running');
    state = tuiReducer(state, { type: 'RUN_CANCEL' });
    expect(state.run.phase).toBe('cancelling');
    state = tuiReducer(state, { type: 'RUN_FINISHED', cancelled: true });
    expect(state.run.phase).toBe('cancelled');
  });

  it('preserves the route selection when progress arrives', () => {
    let state: AppState = { ...createInitialState(), selectedRouteId: 'GET /users' };
    state = tuiReducer(state, { type: 'RUN_RESULT', routeId: 'GET /other', result: { status: 'passed' } });
    expect(state.selectedRouteId).toBe('GET /users');
    expect(state.run.results['GET /other']?.status).toBe('passed');
  });
});
