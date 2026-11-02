import { describe, it, expect } from 'vitest';
import {
  createInitialState,
  tuiReducer,
} from '../src/tui/state.js';

describe('TUI Pure State Machine & Reducer', () => {
  it('creates initial state with default dimensions and home screen', () => {
    const state = createInitialState(100, 28);
    expect(state.screen).toBe('home');
    expect(state.width).toBe(100);
    expect(state.height).toBe(28);
    expect(state.selectedMenuIndex).toBe(0);
    expect(state.showHelp).toBe(false);
    expect(state.toast).toBeUndefined();
  });

  it('navigates menu up and down within bounds', () => {
    let state = createInitialState(100, 28);
    // Move down
    state = tuiReducer(state, { type: 'NAV_DOWN' });
    expect(state.selectedMenuIndex).toBe(1);

    state = tuiReducer(state, { type: 'NAV_DOWN' });
    expect(state.selectedMenuIndex).toBe(2);

    // Clamps at bottom
    state = tuiReducer(state, { type: 'NAV_DOWN' });
    expect(state.selectedMenuIndex).toBe(2);

    // Moves up
    state = tuiReducer(state, { type: 'NAV_UP' });
    expect(state.selectedMenuIndex).toBe(1);

    // Clamps at top
    state = tuiReducer(state, { type: 'NAV_UP' });
    state = tuiReducer(state, { type: 'NAV_UP' });
    expect(state.selectedMenuIndex).toBe(0);
  });

  it('switches screen between home and explorer', () => {
    let state = createInitialState(100, 28);
    expect(state.screen).toBe('home');

    // Enter on item 0 opens explorer
    state = tuiReducer(state, { type: 'OPEN_SCREEN', screen: 'explorer' });
    expect(state.screen).toBe('explorer');

    // Esc goes back to home
    state = tuiReducer(state, { type: 'BACK' });
    expect(state.screen).toBe('home');
  });

  it('toggles help modal', () => {
    let state = createInitialState(100, 28);
    expect(state.showHelp).toBe(false);

    state = tuiReducer(state, { type: 'TOGGLE_HELP' });
    expect(state.showHelp).toBe(true);

    // Esc closes help before leaving screen
    state = tuiReducer(state, { type: 'BACK' });
    expect(state.showHelp).toBe(false);
  });

  it('manages toast messages and expiration', () => {
    let state = createInitialState(100, 28);
    state = tuiReducer(state, {
      type: 'SHOW_TOAST',
      message: 'Running tests is not in this version',
      durationMs: 3000,
    });
    expect(state.toast).toBeDefined();
    expect(state.toast?.message).toBe('Running tests is not in this version');

    state = tuiReducer(state, { type: 'CLEAR_TOAST' });
    expect(state.toast).toBeUndefined();
  });

  it('handles terminal resize', () => {
    let state = createInitialState(100, 28);
    state = tuiReducer(state, { type: 'RESIZE', width: 120, height: 35 });
    expect(state.width).toBe(120);
    expect(state.height).toBe(35);
  });
});
