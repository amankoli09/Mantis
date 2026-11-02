import { TerminalSession } from './terminal.js';
import { VirtualRenderer } from './renderer.js';
import { createInitialState, tuiReducer, type AppState } from './state.js';
import { parseKeySequence } from './keys.js';
import { viewHome } from './views/home.js';
import { viewExplorer } from './views/explorer.js';
import { loadProjectSummary } from './data.js';

export interface LaunchTuiOptions {
  projectPath?: string;
  noColor?: boolean;
}

/**
 * Main entry point for Mantis TUI.
 * Exclusively read-only: sends zero network traffic and executes zero user code.
 */
export async function launchTui(options: LaunchTuiOptions = {}): Promise<number> {
  const terminal = new TerminalSession({
    stdin: process.stdin,
    stdout: process.stdout,
  });

  const renderer = new VirtualRenderer(process.stdout);
  const noColor = Boolean(
    options.noColor ||
      process.env.NO_COLOR ||
      process.argv.includes('--no-color')
  );

  let state: AppState = createInitialState(
    process.stdout.columns || 100,
    process.stdout.rows || 28
  );

  function renderCurrent(): void {
    const lines =
      state.screen === 'explorer'
        ? viewExplorer(state, { noColor })
        : viewHome(state, { noColor });
    renderer.render(lines);
  }

  return new Promise<number>((resolve) => {
    let resolved = false;

    function cleanupAndExit(code = 0): void {
      if (resolved) return;
      resolved = true;
      process.stdout.removeListener('resize', onResize);
      process.stdin.removeListener('data', onData);
      terminal.restore();
      resolve(code);
    }

    terminal.enter();

    function dispatch(action: Parameters<typeof tuiReducer>[1]): void {
      state = tuiReducer(state, action);
      if (state.quitting) {
        cleanupAndExit(0);
        return;
      }
      renderCurrent();
    }

    function onResize(): void {
      dispatch({
        type: 'RESIZE',
        width: process.stdout.columns || 100,
        height: process.stdout.rows || 28,
      });
    }

    function onData(chunk: Buffer): void {
      const key = parseKeySequence(chunk);

      // Handle Ctrl+C or 'q'
      if (key === 'ctrl-c' || key === 'q') {
        dispatch({ type: 'QUIT' });
        return;
      }

      // Help toggle
      if (key === '?') {
        dispatch({ type: 'TOGGLE_HELP' });
        return;
      }

      // Back / Esc
      if (key === 'escape') {
        dispatch({ type: 'BACK' });
        return;
      }

      if (state.screen === 'home') {
        if (key === 'up') {
          dispatch({ type: 'NAV_UP' });
        } else if (key === 'down') {
          dispatch({ type: 'NAV_DOWN' });
        } else if (key === 'enter') {
          if (state.selectedMenuIndex === 0) {
            dispatch({ type: 'OPEN_SCREEN', screen: 'explorer' });
          } else if (state.selectedMenuIndex === 1) {
            if (state.data?.lastSession) {
              dispatch({
                type: 'SHOW_TOAST',
                message: `Last run had ${state.data.lastSession.findingsCount} findings. Full report view coming soon.`,
              });
            } else {
              dispatch({
                type: 'SHOW_TOAST',
                message: "No session found. Run 'mantis test' first.",
              });
            }
          } else if (state.selectedMenuIndex === 2) {
            dispatch({
              type: 'SHOW_TOAST',
              message: 'Test runner is coming in a later step.',
            });
          }
        } else if (key === 'f') {
          if (state.data?.lastSession) {
            dispatch({
              type: 'SHOW_TOAST',
              message: `Last run: ${state.data.lastSession.findingsCount} findings (${state.data.lastSession.date})`,
            });
          } else {
            dispatch({
              type: 'SHOW_TOAST',
              message: "No session found. Run 'mantis test' first.",
            });
          }
        } else if (key === 't') {
          dispatch({
            type: 'SHOW_TOAST',
            message: 'Test runner is coming in a later step.',
          });
        }
      } else if (state.screen === 'explorer') {
        if (key === 'escape') {
          dispatch({ type: 'BACK' });
        }
      }
    }

    process.stdout.on('resize', onResize);
    process.stdin.on('data', onData);

    // Initial render
    renderCurrent();

    // Asynchronously fetch project summary in background
    loadProjectSummary(options.projectPath ?? '.')
      .then((data) => {
        if (!resolved) {
          dispatch({ type: 'DATA_LOADED', data });
        }
      })
      .catch((err: unknown) => {
        if (!resolved) {
          dispatch({
            type: 'SHOW_TOAST',
            message: `Scan error: ${(err as Error).message}`,
          });
        }
      });
  });
}
