import { TerminalSession } from './terminal.js';
import { VirtualRenderer } from './renderer.js';
import { createInitialState, tuiReducer, type AppState } from './state.js';
import { parseKeySequence } from './keys.js';
import { viewHome } from './views/home.js';
import { viewExplorer } from './views/explorer.js';
import { loadProjectSummary, readSourceLine } from './data.js';
import { testCommand } from '../commands/test.js';

export interface LaunchTuiOptions {
  projectPath?: string;
  noColor?: boolean;
}

/**
 * Main entry point for Mantis TUI.
 * Scans without executing user code; explicit test selection sends safe requests.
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

    function startTests(): void {
      if (resolved) return;
      resolved = true;
      process.stdout.removeListener('resize', onResize);
      process.stdin.removeListener('data', onData);
      terminal.restore();
      console.log('Running local read-only checks. Configure the server URL with mantis init.\n');
      testCommand(options.projectPath ?? '.', { safeInteractive: true })
        .then(resolve)
        .catch((err: unknown) => {
          console.error(`Test error: ${err instanceof Error ? err.message : String(err)}`);
          resolve(3);
        });
    }

    terminal.enter();

    function dispatch(action: Parameters<typeof tuiReducer>[1]): void {
      state = tuiReducer(state, action);
      if (state.quitting) {
        cleanupAndExit(0);
        return;
      }
      renderCurrent();
      if (state.screen === 'explorer' && action.type !== 'SOURCE_LOADED') {
        const route = state.data?.model?.endpoints.find((e) => e.id === state.selectedRouteId);
        for (const mount of route?.mountChain ?? []) {
          const key = `${mount.filePath}:${mount.line}`;
          if (state.sourceLines[key] !== undefined) continue;
          void readSourceLine(options.projectPath ?? '.', mount.filePath, mount.line).then((text) => {
            if (!resolved) dispatch({ type: 'SOURCE_LOADED', routeId: route!.id, file: mount.filePath, line: mount.line, text: text ?? '' });
          });
        }
      }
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

      if (state.screen === 'explorer' && state.filtering) {
        if (key === 'escape' || key === 'enter') dispatch({ type: 'FILTER_MODE', active: false });
        else if (key === '\x7f' || key === '\b') dispatch({ type: 'SET_FILTER', filter: state.filter.slice(0, -1) });
        else if (!key.startsWith('\x1b') && key !== 'ctrl-c') dispatch({ type: 'SET_FILTER', filter: state.filter + key });
        return;
      }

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
            startTests();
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
          startTests();
        }
      } else if (state.screen === 'explorer') {
        if (key === '/') dispatch({ type: 'FILTER_MODE', active: true });
        else if (key === 'up') dispatch({ type: 'NAV_UP' });
        else if (key === 'down') dispatch({ type: 'NAV_DOWN' });
        else if (key === 'J' && viewExplorer(state, { noColor }).some((line) => line.includes('more lines'))) dispatch({ type: 'SCROLL_EVIDENCE', delta: 1 });
        else if (key === 'K') dispatch({ type: 'SCROLL_EVIDENCE', delta: -1 });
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
