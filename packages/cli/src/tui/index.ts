import { TerminalSession, guardTuiOperation } from './terminal.js';
import { VirtualRenderer } from './renderer.js';
import { createInitialState, selectedRoute, tuiReducer, type AppState } from './state.js';
import { parseKeySequence } from './keys.js';
import { viewHome } from './views/home.js';
import { viewExplorer } from './views/explorer.js';
import { loadProjectSummary, readSourceLine } from './data.js';
import { viewBaseUrl, viewPreflight, viewPreflightError, viewRunSummary, summaryRouteIds } from './views/run.js';
import { runModelRoutes, type RouteRunResult } from './run-coordinator.js';
import { combineReports, createRunConfig, preflightTarget, saveRunSession } from './run-project.js';
import { exportRunReport, type ExportFormat } from './export.js';
import { createTestRunner, ensureServerRunning, type ManagedServer } from '@mantis/runner';
import { promises as fs } from 'node:fs';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Report, RunnerConfig } from '@mantis/core';
import { padWidth, truncateWidth } from './width.js';
import type { ProjectFramework } from '../framework.js';

export interface LaunchTuiOptions {
  projectPath?: string;
  spec?: string;
  adapter?: ProjectFramework;
  noColor?: boolean;
  baseUrl?: string;
}

/**
 * Main entry point for Mantis TUI.
 * Scans without executing user code; explicit test selection sends safe requests.
 */
export async function launchTui(options: LaunchTuiOptions = {}): Promise<number> {
  let interrupt = () => {};
  let fatal: (error: unknown) => void = () => {};
  const terminal = new TerminalSession({
    stdin: process.stdin,
    stdout: process.stdout,
    onInterrupt: () => interrupt(),
    onFatal: (error) => fatal(error),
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
  if (options.baseUrl) state = { ...state, baseUrl: options.baseUrl };
  let controller: AbortController | undefined;
  let completedReport: Report | undefined;
  let completedConfig: RunnerConfig | undefined;
  let sessionMissingConfig = false;
  let preflightSequence = 0;

  function renderCurrent(): void {
    guardTuiOperation(terminal, fatal, () => {
    const lines = state.width < 80 || state.height < 24
      ? [padWidth(truncateWidth(`Terminal too small (now ${state.width}x${state.height}, needs 80x24). Resize to continue.`, state.width), state.width), ...Array.from({ length: Math.max(0, state.height - 1) }, () => ' '.repeat(state.width))]
      : state.screen === 'explorer' ? viewExplorer(state, { noColor })
      : state.screen === 'url' ? viewBaseUrl(state.width, state.height, state.baseUrl)
      : state.screen === 'preflight' ? viewPreflight(state.width, state.height, state.baseUrl)
      : state.screen === 'preflight-error' ? viewPreflightError(state.width, state.height, state.baseUrl, state.preflightError ?? 'Unknown error')
      : state.screen === 'summary' ? viewRunSummary(state)
      : state.screen === 'export' ? [ 'Export report', '[h] HTML  [j] JSON  [t] text  Esc back', ...(state.toast ? [state.toast.message] : []) ]
      : viewHome(state, { noColor });
    renderer.render(lines);
    });
  }

  return new Promise<number>((resolve) => {
    let resolved = false;

    function cleanupAndExit(code = 0): void {
      if (resolved) return;
      resolved = true;
      controller?.abort();
      process.stdout.removeListener('resize', onResize);
      process.stdin.removeListener('data', onData);
      terminal.restore();
      resolve(code);
    }

    fatal = (error) => {
      const directory = path.join(path.resolve(options.projectPath ?? '.'), '.mantis', 'logs');
      const file = path.join(directory, 'tui-error.log');
      let location = file;
      try {
        mkdirSync(directory, { recursive: true });
        writeFileSync(file, `${new Date().toISOString()}\n${error instanceof Error ? error.stack ?? error.message : String(error)}\n`, { flag: 'a' });
      } catch { location = 'details could not be written'; }
      cleanupAndExit(3);
      console.error(`Mantis TUI error (exit 3). Details: ${location}`);
    };
    interrupt = () => {
      if (controller) cancelRun();
      else cleanupAndExit(130);
    };

    function beginRun(routeIds?: string[]): void {
      const model = state.data?.model;
      if (!model || !model.endpoints.length) { dispatch({ type: 'SHOW_TOAST', message: 'No routes available to run.' }); return; }
      const ids = routeIds ?? (state.markedRouteIds.length ? state.markedRouteIds : model.endpoints.map((endpoint) => endpoint.id));
      dispatch({ type: 'RUN_PREFLIGHT', routeIds: ids });
      if (options.spec && !state.baseUrl && !state.data?.baseUrl) {
        dispatch({ type: 'SET_BASE_URL', value: '' });
        dispatch({ type: 'OPEN_SCREEN', screen: 'url' });
        return;
      }
      const fw = model.project?.framework;
      const defaultPort = fw === 'fastapi' || fw === 'flask' || fw === 'django' ? 8000 : fw === 'go' || fw === 'spring' ? 8080 : 3000;
      const url = state.baseUrl || state.data?.baseUrl || `http://127.0.0.1:${defaultPort}`;
      dispatch({ type: 'SET_BASE_URL', value: url });
      void runAfterPreflight(ids);
    }

    async function runAfterPreflight(routeIds: string[]): Promise<void> {
      const sequence = ++preflightSequence;
      const root = path.resolve(options.projectPath ?? '.');
      let started = false;
      let managedServer: ManagedServer | undefined;
      try {
        const config = await createRunConfig(root, state.baseUrl);
        if (typeof ensureServerRunning === 'function') {
          managedServer = await ensureServerRunning({
            projectRoot: root,
            baseUrl: config.baseUrl,
            framework: state.data?.model?.project?.framework,
            autoStart: options.spec ? false : config.server?.autoStart,
            command: config.server?.command,
            cwd: config.server?.cwd,
            env: config.server?.env,
            readyPath: config.server?.readyPath,
            timeoutMs: config.server?.timeoutMs,
          });
        }
        if (sequence !== preflightSequence || resolved) return;
        const check = await preflightTarget(config.baseUrl);
        if (sequence !== preflightSequence || resolved) return;
        if (!check.ok) { dispatch({ type: 'PREFLIGHT_ERROR', message: check.error ?? 'Target unreachable' }); return; }
        const model = state.data?.model;
        if (!model || resolved) return;
        const active = new AbortController();
        controller = active;
        completedConfig = config;
        try { await fs.access(path.join(root, 'mantis.config.json')); sessionMissingConfig = false; }
        catch { sessionMissingConfig = true; }
        dispatch({ type: 'OPEN_SCREEN', screen: 'explorer' });
        dispatch({ type: 'RUN_STARTED' });
        started = true;
        const start = Date.now();
        const results: Record<string, RouteRunResult> = {};
        let pending: Record<string, RouteRunResult> = {};
        let frame: ReturnType<typeof setTimeout> | undefined;
        const flush = () => {
          frame = undefined;
          const updates = pending;
          pending = {};
          if (!resolved && Object.keys(updates).length) dispatch({ type: 'RUN_BATCH', results: updates });
        };
        await runModelRoutes(model, config, routeIds, {
          signal: active.signal,
          runner: createTestRunner(config, { signal: active.signal }),
          progress: (id, result) => {
            results[id] = result;
            pending[id] = result;
            if (!frame) frame = setTimeout(flush, 34);
          },
        });
        if (frame) clearTimeout(frame);
        flush();
        const durationMs = Date.now() - start;
        completedReport = combineReports(results, durationMs);
        let sessionPath: string | undefined;
        try { sessionPath = await saveRunSession(root, config, results, durationMs); }
        catch (error) { dispatch({ type: 'SHOW_TOAST', message: `Could not save session: ${error instanceof Error ? error.message : String(error)}` }); }
        controller = undefined;
        const canSaveConfig = sessionMissingConfig && !active.signal.aborted && Object.values(results).some((result) => Boolean(result.execution?.response));
        if (!resolved) dispatch({ type: 'RUN_FINISHED', cancelled: active.signal.aborted, durationMs, sessionPath, canSaveConfig });
      } catch (error) {
        if (resolved || sequence !== preflightSequence) return;
        if (started) fatal(error);
        else dispatch({ type: 'PREFLIGHT_ERROR', message: error instanceof Error ? error.message : String(error) });
      } finally {
        await managedServer?.stop();
      }
    }

    function cancelRun(): void {
      if (state.run.phase === 'cancelling') { cleanupAndExit(130); return; }
      if (controller) { dispatch({ type: 'RUN_CANCEL' }); controller.abort(); }
    }

    guardTuiOperation(terminal, fatal, () => terminal.enter());
    if (resolved) return;

    function dispatch(action: Parameters<typeof tuiReducer>[1]): void {
      guardTuiOperation(terminal, fatal, () => {
      state = tuiReducer(state, action);
      if (state.quitting) {
        cleanupAndExit(0);
        return;
      }
      renderCurrent();
      if (state.screen === 'explorer' && action.type !== 'SOURCE_LOADED') {
        const route = selectedRoute(state);
        for (const mount of route?.mountChain ?? []) {
          const key = `${mount.filePath}:${mount.line}`;
          if (state.sourceLines[key] !== undefined) continue;
          void readSourceLine(options.projectPath ?? '.', mount.filePath, mount.line).then((text) => {
            if (!resolved) dispatch({ type: 'SOURCE_LOADED', routeId: route!.id, file: mount.filePath, line: mount.line, text: text ?? '' });
          });
        }
      }
      });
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

      if (state.screen === 'url') {
        if (key === 'escape') { preflightSequence++; dispatch({ type: 'OPEN_SCREEN', screen: 'explorer' }); }
        else if (key === 'enter') {
          dispatch({ type: 'RUN_PREFLIGHT', routeIds: state.run.routeIds });
          void runAfterPreflight(state.run.routeIds);
        }
        else if (key === 'ctrl-c') cleanupAndExit(130);
        else if (key === '\x7f' || key === '\b') dispatch({ type: 'SET_BASE_URL', value: state.baseUrl.slice(0, -1) });
        else if (!key.startsWith('\x1b') && [...key].every((char) => { const code = char.codePointAt(0)!; return code >= 32 && code !== 127; })) dispatch({ type: 'SET_BASE_URL', value: (state.baseUrl + key).slice(0, 2048) });
        return;
      }
      if (state.screen === 'preflight-error') {
        if (key === 'r') {
          dispatch({ type: 'RUN_PREFLIGHT', routeIds: state.run.routeIds });
          void runAfterPreflight(state.run.routeIds);
        }
        else if (key === 'u') dispatch({ type: 'OPEN_SCREEN', screen: 'url' });
        else if (key === 'escape') { preflightSequence++; dispatch({ type: 'OPEN_SCREEN', screen: 'explorer' }); }
        else if (key === 'ctrl-c' || key === 'q') cleanupAndExit(key === 'ctrl-c' ? 130 : 0);
        return;
      }
      if (state.screen === 'preflight') {
        if (key === 'ctrl-c' || key === 'q') cleanupAndExit(key === 'ctrl-c' ? 130 : 0);
        return;
      }
      if (state.run.phase === 'running' || state.run.phase === 'cancelling') {
        if (key === 'ctrl-c' || (key === 'escape' && state.run.phase === 'running')) cancelRun();
        else if (key === 'up') dispatch({ type: 'NAV_UP' });
        else if (key === 'down') dispatch({ type: 'NAV_DOWN' });
        return;
      }
      if (state.screen === 'summary') {
        if (key === 'e') dispatch({ type: 'OPEN_SCREEN', screen: 'export' });
        else if (key === 'r') beginRun(state.run.routeIds);
        else if (key === 'escape') dispatch({ type: 'OPEN_SCREEN', screen: 'explorer' });
        else if (key === 'up' || key === 'down') dispatch({ type: 'SUMMARY_MOVE', delta: key === 'up' ? -1 : 1, max: summaryRouteIds(state).length - 1 });
        else if (key === 'enter') { const id = summaryRouteIds(state)[state.summaryIndex]; if (id) dispatch({ type: 'SELECT_ROUTE', routeId: id }); }
        else if (key === 's' && state.run.canSaveConfig && completedConfig && state.run.phase === 'done') {
          const target = path.join(path.resolve(options.projectPath ?? '.'), 'mantis.config.json');
          const config = { baseUrl: completedConfig.baseUrl, allowedEffects: ['read'], skip: [], pathParamSamples: completedConfig.pathParamSamples, limits: completedConfig.limits, allowRemote: false, followRedirects: false };
          void fs.writeFile(target, JSON.stringify(config, null, 2) + '\n', { flag: 'wx' }).then(() => { sessionMissingConfig = false; dispatch({ type: 'CONFIG_SAVED' }); dispatch({ type: 'SHOW_TOAST', message: `Saved ${target}` }); }).catch((error: unknown) => dispatch({ type: 'SHOW_TOAST', message: `Config not saved: ${error instanceof Error ? error.message : String(error)}` }));
        } else if (key === 'q' || key === 'ctrl-c') cleanupAndExit(key === 'ctrl-c' ? 130 : 0);
        return;
      }
      if (state.screen === 'export') {
        if (key === 'escape') dispatch({ type: 'OPEN_SCREEN', screen: 'summary' });
        else if ((key === 'h' || key === 'j' || key === 't') && completedReport) {
          const format: ExportFormat = key === 'h' ? 'html' : key === 'j' ? 'json' : 'txt';
          void exportRunReport(options.projectPath ?? '.', format, completedReport).then((file) => { dispatch({ type: 'OPEN_SCREEN', screen: 'summary' }); dispatch({ type: 'SHOW_TOAST', message: `Report written: ${file}` }); }).catch((error: unknown) => dispatch({ type: 'SHOW_TOAST', message: `Export failed: ${error instanceof Error ? error.message : String(error)}` }));
        }
        return;
      }

      if (state.screen === 'explorer' && state.filtering) {
        if (key === 'escape' || key === 'enter') dispatch({ type: 'FILTER_MODE', active: false });
        else if (key === '\x7f' || key === '\b') dispatch({ type: 'SET_FILTER', filter: state.filter.slice(0, -1) });
        else if (key === 'ctrl-c') cleanupAndExit(130);
        else if (!key.startsWith('\x1b')) dispatch({ type: 'SET_FILTER', filter: state.filter + key });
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
            beginRun();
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
          beginRun();
        }
      } else if (state.screen === 'explorer') {
        if (key === 'tab' || key === 'right' || key === 'left') dispatch({ type: 'DETAIL_TAB', delta: key === 'left' ? -1 : 1 });
        else if (key === 'enter') dispatch({ type: 'DETAIL_TAB', delta: 1 });
        else if (key === '/') dispatch({ type: 'FILTER_MODE', active: true });
        else if (key === ' ') dispatch({ type: 'TOGGLE_ROUTE_MARK' });
        else if (key === 'R' || key === 'r') beginRun();
        else if ((key === 'S' || key === 's') && completedReport) dispatch({ type: 'OPEN_SCREEN', screen: 'summary' });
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
    loadProjectSummary(options.projectPath ?? '.', options.spec, options.adapter)
      .then((data) => {
        if (!resolved) {
          dispatch({ type: 'DATA_LOADED', data });
          if (state.screen === 'home' && data.model?.endpoints.length) dispatch({ type: 'OPEN_SCREEN', screen: 'explorer' });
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
