/**
 * Pure state machine and reducer for Mantis TUI.
 * Zero I/O, completely deterministic and testable.
 */

import type { ApiModel } from '@mantis/core';

export type ScreenType = 'home' | 'explorer';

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
  filter: string;
  filtering: boolean;
  selectedRouteId?: string;
  evidenceScroll: number;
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
  | { type: 'SET_FILTER'; filter: string }
  | { type: 'FILTER_MODE'; active: boolean }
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
    filter: '', filtering: false, evidenceScroll: 0, sourceLines: {},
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
    case 'SET_FILTER': {
      const routes = (state.data?.model?.endpoints ?? []).filter((e) => `${e.method} ${e.path}`.toLowerCase().includes(action.filter.toLowerCase()));
      return { ...state, filter: action.filter, selectedRouteId: routes[0]?.id, evidenceScroll: 0 };
    }
    case 'FILTER_MODE': return { ...state, filtering: action.active };
    case 'SCROLL_EVIDENCE': return { ...state, evidenceScroll: Math.max(0, state.evidenceScroll + action.delta) };
    case 'SOURCE_LOADED': {
      const route = state.data?.model?.endpoints.find((e) => e.id === state.selectedRouteId);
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
      return { ...state, data: action.data, loading: false, selectedRouteId: action.data.model?.endpoints[0]?.id };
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
  const index = Math.max(0, routes.findIndex((e) => e.id === state.selectedRouteId));
  return { ...state, selectedRouteId: routes[Math.max(0, Math.min(routes.length - 1, index + delta))]?.id, evidenceScroll: 0 };
}

