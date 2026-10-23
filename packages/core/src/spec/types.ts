import type { Finding } from '../schema/test-engine.js';
import type { Endpoint } from '../schema/endpoint.js';

export interface ParsedSpecParameter {
  name: string;
  in: 'path' | 'query' | 'header' | 'cookie' | 'body';
  required: boolean;
  type?: string;
  description?: string;
}

export interface ParsedSpecEndpoint {
  method: string;
  path: string;
  summary?: string;
  description?: string;
  parameters: ParsedSpecParameter[];
  requestBodyProperties?: string[];
  security?: Array<Record<string, string[]>>;
  line?: number;
}

export interface ParsedSpec {
  title?: string;
  version?: string;
  servers: string[];
  serverBasePaths: string[];
  endpoints: ParsedSpecEndpoint[];
}

export interface SpecCheckSummary {
  matchedEndpoints: number;
  totalFindings: number;
  uncertainEndpointsCount: number;
  byRule: Record<string, number>;
}

export interface SpecCheckResult {
  specFile: string;
  findings: Finding[];
  uncertainEndpoints: Endpoint[];
  summary: SpecCheckSummary;
}

export interface SpecCheckOptions {
  serverBasePath?: string;
}
