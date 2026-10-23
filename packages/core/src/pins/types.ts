import type { HttpMethod } from '../schema/endpoint.js';
import type {
  Finding,
  FindingEvidence,
  FindingSource,
  FindingRequestExcerpt,
  FindingResponseExcerpt,
} from '../schema/test-engine.js';
import type { ExecutionResult } from '../schema/runner.js';

export interface PinnedRequest {
  method: HttpMethod;
  path: string;
  headers: Record<string, string>;
  query?: Record<string, unknown>;
  body?: unknown;
}

export interface PinExpectedBehavior {
  ruleId: string;
  description: string;
  assertion: string;
  expectedStatus?: number | number[];
}

export interface RegressionPin {
  version: 1;
  fingerprint: string;
  endpointId: string;
  request: PinnedRequest;
  expectedBehavior: PinExpectedBehavior;
  originalEvidence: FindingEvidence;
  source: FindingSource;
  lastKnownState: 'failing' | 'fixed';
}

export type PinReplayState = 'still-failing' | 'fixed' | 'regressed' | 'changed' | 'skipped';

export interface PinReplayResult {
  pin: RegressionPin;
  state: PinReplayState;
  message: string;
  skipReason?: string;
  finding?: Finding;
  executionResult?: ExecutionResult;
  httpExchange?: {
    request: FindingRequestExcerpt;
    response?: FindingResponseExcerpt;
    error?: string;
  };
}

export interface PinReplaySummary {
  total: number;
  fixed: number;
  stillFailing: number;
  regressed: number;
  changed: number;
  skipped: number;
}
