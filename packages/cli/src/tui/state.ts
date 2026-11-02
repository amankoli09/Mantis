/**
 * Pure state machine and reducer for Mantis TUI.
 * Zero I/O, completely deterministic and testable.
 */

export type ScreenType = 'home' | 'explorer';

export interface ProjectSummary {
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
    case 'NAV_DOWN': {
      const nextIdx = Math.min(2, state.selectedMenuIndex + 1);
      return { ...state, selectedMenuIndex: nextIdx };
    }
    case 'NAV_UP': {
      const prevIdx = Math.max(0, state.selectedMenuIndex - 1);
      return { ...state, selectedMenuIndex: prevIdx };
    }
    case 'OPEN_SCREEN':
      return { ...state, screen: action.screen, showHelp: false };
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
      return { ...state, data: action.data, loading: false };
    case 'RESIZE':
      return { ...state, width: action.width, height: action.height };
    case 'QUIT':
      return { ...state, quitting: true };
    default:
      return state;
  }
}

