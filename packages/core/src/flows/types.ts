import type { Endpoint } from '../schema/endpoint.js';
import type { Finding } from '../schema/test-engine.js';

export type FlowStepKind = 'create' | 'read' | 'update' | 'delete' | 'verify-deleted';

export interface FlowStep {
  kind: FlowStepKind;
  endpoint: Endpoint;
  expectedStatus: number[];
  description: string;
}

export interface StatefulFlow {
  id: string;
  resourceName: string;
  createEndpoint: Endpoint;
  readEndpoint?: Endpoint;
  updateEndpoint?: Endpoint;
  deleteEndpoint?: Endpoint;
  idParamName: string;
  steps: FlowStep[];
}

export interface FlowStepExecution {
  step: FlowStep;
  status: number;
  durationMs: number;
  success: boolean;
  error?: string;
}

export interface FlowRunResult {
  flowId: string;
  resourceName: string;
  success: boolean;
  createdResourceId?: string;
  cleanedUp: boolean;
  leftovers: string[];
  executions: FlowStepExecution[];
  findings: Finding[];
}

export interface StatefulFlowConfig {
  enabled?: boolean;
  disposableEnvironment?: boolean;
  maxFlows?: number;
  maxRequests?: number;
}
