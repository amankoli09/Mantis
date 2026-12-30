/**
 * Pure state machine and reducer for Mantis TUI.
 * Zero I/O, completely deterministic and testable.
 */

import type { ApiModel } from '@mantis/core';
import type { RouteRunResult } from './run-coordinator.js';

export type ScreenType = 'home' | 'explorer' | 'url' | 'preflight' | 'preflight-error' | 'summary' | 'export';

export interface ProjectSummary {
  model?: ApiModel;
  projectName: string;
  stack: string;
  folder: string;
  routesCount: number;
  confirmedCount: number;
  uncertainCount: number;
  readCount: number;
  writeCount: number;
  destructiveCount: number;
  authFoundCount: number;
  authMissingCount: number;
  filesCount: number;
  scanMs: number;
  baseUrl?: string;
  lastSession?: {
    date: string;
    findingsCount: number;
    maxSeverity?: string;
  };
  diagnosticsCount: number;
  scanError?: string;
  configError?: string;
}

export interface AppState {
  baseUrl: string;
  preflightError?: string;
  markedRouteIds: string[];
  run: {
    phase: 'idle' | 'preflight' | 'running' | 'cancelling' | 'cancelled' | 'done' | 'error';
    routeIds: string[];
    results: Record<string, RouteRunResult>;
    sessionPath?: string;
    durationMs?: number;
    canSaveConfig?: boolean;
  };
  filter: string;
  filtering: boolean;
  selectedRouteId?: string;
  selectedRouteIndex?: number;
  evidenceScroll: number;
  detailTab: number;
  summaryIndex: number;
  sourceLines: Record<string, string>;
  screen: ScreenType;
  width: number;
  height: number;
  selectedMenuIndex: number;
  showHelp: boolean;
  toast?: {
    message: string;
    expiresAt: number;
  };
  data?: ProjectSummary;
  loading: boolean;
  quitting: boolean;
}

export type TuiAction =
  | { type: 'SET_BASE_URL'; value: string }
  | { type: 'PREFLIGHT_ERROR'; message: string }
  | { type: 'TOGGLE_ROUTE_MARK' }
  | { type: 'RUN_PREFLIGHT'; routeIds: string[] }
  | { type: 'RUN_STARTED' }
  | { type: 'RUN_CANCEL' }
  | { type: 'RUN_FINISHED'; cancelled: boolean; sessionPath?: string; durationMs?: number; canSaveConfig?: boolean }
  | { type: 'RUN_RESULT'; routeId: string; result: RouteRunResult }
  | { type: 'RUN_BATCH'; results: Record<string, RouteRunResult> }
  | { type: 'SUMMARY_MOVE'; delta: number; max: number }
  | { type: 'SELECT_ROUTE'; routeId: string }
  | { type: 'CONFIG_SAVED' }
  | { type: 'SET_FILTER'; filter: string }
  | { type: 'FILTER_MODE'; active: boolean }
  | { type: 'DETAIL_TAB'; delta: number }
  | { type: 'SCROLL_EVIDENCE'; delta: number }
  | { type: 'SOURCE_LOADED'; routeId: string; file: string; line: number; text: string }
  | { type: 'NAV_UP' }
  | { type: 'NAV_DOWN' }
  | { type: 'OPEN_SCREEN'; screen: ScreenType }
  | { type: 'BACK' }
  | { type: 'TOGGLE_HELP' }
  | { type: 'SHOW_TOAST'; message: string; durationMs?: number }
  | { type: 'CLEAR_TOAST' }
  | { type: 'DATA_LOADED'; data: ProjectSummary }
  | { type: 'RESIZE'; width: number; height: number }
  | { type: 'QUIT' };

export function createInitialState(width = 100, height = 28): AppState {
  return {
    baseUrl: '',
    markedRouteIds: [], run: { phase: 'idle', routeIds: [], results: {} },
    filter: '', filtering: false, evidenceScroll: 0, detailTab: 0, summaryIndex: 0, sourceLines: {},
    screen: 'home',
    width,
    height,
    selectedMenuIndex: 0,
    showHelp: false,
    loading: true,
    quitting: false,
  };
}

export function tuiReducer(state: AppState, action: TuiAction): AppState {
  switch (action.type) {
    case 'SET_BASE_URL': return { ...state, baseUrl: action.value };
    case 'PREFLIGHT_ERROR': return { ...state, screen: 'preflight-error', preflightError: action.message, run: { ...state.run, phase: 'error' } };
    case 'TOGGLE_ROUTE_MARK': {
      const id = state.selectedRouteId;
      if (!id) return state;
      return { ...state, markedRouteIds: state.markedRouteIds.includes(id) ? state.markedRouteIds.filter((item) => item !== id) : [...state.markedRouteIds, id] };
    }
    case 'RUN_PREFLIGHT': return { ...state, screen: 'preflight', run: { phase: 'preflight', routeIds: action.routeIds, results: {} } };
    case 'RUN_STARTED': return { ...state, run: { ...state.run, phase: 'running' } };
    case 'RUN_CANCEL': return { ...state, run: { ...state.run, phase: 'cancelling' } };
    case 'RUN_FINISHED': return { ...state, screen: 'summary', run: { ...state.run, phase: action.cancelled ? 'cancelled' : 'done', sessionPath: action.sessionPath, durationMs: action.durationMs, canSaveConfig: action.canSaveConfig } };
    case 'RUN_RESULT': return { ...state, run: { ...state.run, results: { ...state.run.results, [action.routeId]: action.result } } };
    case 'RUN_BATCH': return { ...state, run: { ...state.run, results: { ...state.run.results, ...action.results } } };
    case 'SUMMARY_MOVE': return { ...state, summaryIndex: Math.max(0, Math.min(action.max, state.summaryIndex + action.delta)) };
    case 'SELECT_ROUTE': return { ...state, screen: 'explorer', filter: '', selectedRouteId: action.routeId, selectedRouteIndex: undefined, evidenceScroll: 0 };
    case 'CONFIG_SAVED': return { ...state, run: { ...state.run, canSaveConfig: false } };
    case 'SET_FILTER': {
      const routes = (state.data?.model?.endpoints ?? []).filter((e) => `${e.method} ${e.path}`.toLowerCase().includes(action.filter.toLowerCase()));
      return { ...state, filter: action.filter, selectedRouteId: routes[0]?.id, selectedRouteIndex: 0, evidenceScroll: 0 };
    }
    case 'FILTER_MODE': return { ...state, filtering: action.active };
    case 'DETAIL_TAB': return { ...state, detailTab: ((state.detailTab ?? 0) + action.delta + 4) % 4, evidenceScroll: 0 };
    case 'SCROLL_EVIDENCE': return { ...state, evidenceScroll: Math.max(0, state.evidenceScroll + action.delta) };
    case 'SOURCE_LOADED': {
      const route = selectedRoute(state);
      if (route?.id !== action.routeId || !route.mountChain?.some((m) => m.filePath === action.file && m.line === action.line)) return state;
      return { ...state, sourceLines: { ...state.sourceLines, [`${action.file}:${action.line}`]: action.text } };
    }
    case 'NAV_DOWN': {
      if (state.screen === 'explorer') return moveRoute(state, 1);
      const nextIdx = Math.min(2, state.selectedMenuIndex + 1);
      return { ...state, selectedMenuIndex: nextIdx };
    }
    case 'NAV_UP': {
      if (state.screen === 'explorer') return moveRoute(state, -1);
      const prevIdx = Math.max(0, state.selectedMenuIndex - 1);
      return { ...state, selectedMenuIndex: prevIdx };
    }
    case 'OPEN_SCREEN':
      return { ...state, screen: action.screen, showHelp: false, selectedRouteId: state.selectedRouteId ?? state.data?.model?.endpoints[0]?.id };
    case 'BACK':
      if (state.showHelp) {
        return { ...state, showHelp: false };
      }
      return { ...state, screen: 'home' };
    case 'TOGGLE_HELP':
      return { ...state, showHelp: !state.showHelp };
    case 'SHOW_TOAST':
      return {
        ...state,
        toast: {
          message: action.message,
          expiresAt: Date.now() + (action.durationMs ?? 3000),
        },
      };
    case 'CLEAR_TOAST':
      return { ...state, toast: undefined };
    case 'DATA_LOADED':
      return { ...state, data: action.data, loading: false, selectedRouteId: action.data.model?.endpoints[0]?.id, selectedRouteIndex: 0 };
    case 'RESIZE':
      return { ...state, width: action.width, height: action.height };
    case 'QUIT':
      return { ...state, quitting: true };
    default:
      return state;
  }
}

function moveRoute(state: AppState, delta: number): AppState {
  const routes = (state.data?.model?.endpoints ?? []).filter((e) => `${e.method} ${e.path}`.toLowerCase().includes(state.filter.toLowerCase()));
  const index = selectedRouteIndex(state, routes);
  const next = Math.max(0, Math.min(routes.length - 1, index + delta));
  return { ...state, selectedRouteId: routes[next]?.id, selectedRouteIndex: next, evidenceScroll: 0 };
}

export function selectedRouteIndex(state: AppState, routes: NonNullable<ProjectSummary['model']>['endpoints']): number {
  const index = state.selectedRouteIndex;
  if (index !== undefined && routes[index]?.id === state.selectedRouteId) return index;
  return Math.max(0, routes.findIndex((route) => route.id === state.selectedRouteId));
}

export function selectedRoute(state: AppState) {
  const routes = (state.data?.model?.endpoints ?? []).filter((e) => `${e.method} ${e.path}`.toLowerCase().includes(state.filter.toLowerCase()));
  return routes[selectedRouteIndex(state, routes)];
}

