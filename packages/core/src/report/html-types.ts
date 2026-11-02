import type { Report, Finding } from '../schema/test-engine.js';
import type { ApiModel } from '../schema/model.js';
import type { Endpoint } from '../schema/endpoint.js';

export interface DiffReportDelta {
  passed: number;
  failed: number;
  skipped: number;
  total: number;
}

export interface HtmlDiffData {
  titleA?: string;
  titleB?: string;
  addedEndpoints?: Array<string | Endpoint>;
  removedEndpoints?: Array<string | Endpoint>;
  modifiedEndpoints?: Array<{
    endpointId: string;
    changes: string[];
  }>;
  newFindings?: Finding[];
  resolvedFindings?: Finding[];
  summaryDelta?: DiffReportDelta;
}

export interface HtmlReportOptions {
  report?: Report;
  model?: ApiModel;
  diff?: HtmlDiffData;
  title?: string;
  subtitle?: string;
}

export interface NormalizedEndpointItem {
  id: string;
  method: string;
  path: string;
  confidence: 'confirmed' | 'uncertain';
  confidenceReason?: string;
  effect: 'read' | 'write' | 'destructive' | 'unknown';
  authType: string;
  provenance: {
    filePath: string;
    line: number;
  };
  paramsCount: number;
  hasRequestBody: boolean;
  testStatus?: 'passed' | 'failed' | 'skipped' | 'not-run' | 'untested';
}
