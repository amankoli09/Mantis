import { describe, it, expect } from 'vitest';
import type { ApiModel, RunnerConfig, RequestPlan, ExecutionResult } from '../src/index.js';
import { inferStatefulFlows, runStatefulFlow } from '../src/index.js';

const mockModel: ApiModel = {
  modelVersion: '1.2.0',
  project: {
    name: 'test-app',
    root: '/app',
    framework: 'express',
    language: 'javascript',
  },
  endpoints: [
    {
      id: 'POST /api/items',
      method: 'POST',
      path: '/api/items',
      effect: 'write',
      confidence: 'confirmed',
      auth: { type: 'none' },
      params: [{ name: 'name', in: 'body', required: true, type: 'string', provenance: { kind: 'literal', filePath: 'app.js', line: 10 } }],
      responses: [],
      middleware: [],
      provenance: { kind: 'literal', filePath: 'app.js', line: 10 },
    },
    {
      id: 'GET /api/items/:id',
      method: 'GET',
      path: '/api/items/:id',
      effect: 'read',
      confidence: 'confirmed',
      auth: { type: 'none' },
      params: [{ name: 'id', in: 'path', required: true, type: 'string', provenance: { kind: 'literal', filePath: 'app.js', line: 15 } }],
      responses: [],
      middleware: [],
      provenance: { kind: 'literal', filePath: 'app.js', line: 15 },
    },
    {
      id: 'PUT /api/items/:id',
      method: 'PUT',
      path: '/api/items/:id',
      effect: 'write',
      confidence: 'confirmed',
      auth: { type: 'none' },
      params: [{ name: 'id', in: 'path', required: true, type: 'string', provenance: { kind: 'literal', filePath: 'app.js', line: 20 } }],
      responses: [],
      middleware: [],
      provenance: { kind: 'literal', filePath: 'app.js', line: 20 },
    },
    {
      id: 'DELETE /api/items/:id',
      method: 'DELETE',
      path: '/api/items/:id',
      effect: 'destructive',
      confidence: 'confirmed',
      auth: { type: 'none' },
      params: [{ name: 'id', in: 'path', required: true, type: 'string', provenance: { kind: 'literal', filePath: 'app.js', line: 25 } }],
      responses: [],
      middleware: [],
      provenance: { kind: 'literal', filePath: 'app.js', line: 25 },
    },
  ],
  diagnostics: [],
  metadata: { scannedAt: new Date().toISOString() },
};

const baseConfig: RunnerConfig = {
  baseUrl: 'http://127.0.0.1:3000',
  skip: [],
  allowedEffects: ['read', 'write', 'destructive'],
  pathParamSamples: { id: '1' },
  limits: {
    timeoutMs: 5000,
    maxResponseBytes: 1024 * 1024,
    maxRequests: 50,
    concurrency: 1,
    retries: 0,
  },
  allowRemote: false,
  followRedirects: false,
};

describe('M3-11: Stateful Flows Engine', () => {
  it('infers complete lifecycle flow from matching endpoints', () => {
    const flows = inferStatefulFlows(mockModel);
    expect(flows).toHaveLength(1);
    expect(flows[0]?.resourceName).toBe('items');
    expect(flows[0]?.steps.map((s) => s.kind)).toEqual([
      'create',
      'read',
      'update',
      'delete',
      'verify-deleted',
    ]);
  });

  it('refuses to execute when disposableEnvironment is false or omitted', async () => {
    const flows = inferStatefulFlows(mockModel);
    const mockRunner = {
      async execute(): Promise<ExecutionResult> {
        throw new Error('Should not be called');
      },
    };

    await expect(
      runStatefulFlow(flows[0]!, baseConfig, mockRunner),
    ).rejects.toThrow('disposableEnvironment declaration');
  });

  it('executes clean lifecycle flow when API behaves correctly', async () => {
    const flows = inferStatefulFlows(mockModel);
    const executedMethods: string[] = [];

    const mockRunner = {
      async execute(plan: RequestPlan): Promise<ExecutionResult> {
        executedMethods.push(plan.method);
        let status = 200;
        let body = JSON.stringify({ id: 'item_99' });

        if (plan.method === 'POST') {
          status = 201;
          body = JSON.stringify({ id: 'item_99' });
        } else if (plan.method === 'DELETE') {
          status = 204;
          body = '';
        } else if (plan.method === 'GET' && executedMethods.filter((m) => m === 'GET').length === 2) {
          // verify-deleted GET
          status = 404;
          body = JSON.stringify({ error: 'not found' });
        }

        return {
          endpointId: plan.endpointId,
          request: plan,
          response: {
            status,
            statusText: 'OK',
            headers: { 'content-type': 'application/json' },
            body,
            truncated: false,
            byteLength: body.length,
          },
          durationMs: 5,
        };
      },
    };

    const result = await runStatefulFlow(
      flows[0]!,
      { ...baseConfig, disposableEnvironment: true },
      mockRunner,
    );

    expect(result.success).toBe(true);
    expect(result.createdResourceId).toBe('item_99');
    expect(result.cleanedUp).toBe(true);
    expect(result.findings).toHaveLength(0);
    expect(executedMethods).toEqual(['POST', 'GET', 'PUT', 'DELETE', 'GET']);
  });

  it('detects bug: resource still readable after delete returns 200', async () => {
    const flows = inferStatefulFlows(mockModel);

    const mockRunner = {
      async execute(plan: RequestPlan): Promise<ExecutionResult> {
        let status = 200;
        const body = JSON.stringify({ id: 'item_99' });

        if (plan.method === 'POST') {
          status = 201;
        } else if (plan.method === 'DELETE') {
          status = 200;
        } else if (plan.method === 'GET') {
          // Bug: still returns 200 even on verify-deleted!
          status = 200;
        }

        return {
          endpointId: plan.endpointId,
          request: plan,
          response: {
            status,
            statusText: 'OK',
            headers: { 'content-type': 'application/json' },
            body,
            truncated: false,
            byteLength: body.length,
          },
          durationMs: 5,
        };
      },
    };

    const result = await runStatefulFlow(
      flows[0]!,
      { ...baseConfig, disposableEnvironment: true },
      mockRunner,
    );

    expect(result.success).toBe(false);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.ruleId).toBe('flow-resource-still-readable-after-delete');
    expect(result.findings[0]?.severity).toBe('error');
    expect(result.findings[0]?.confidence).toBe('high');
  });

  it('runs guaranteed cleanup DELETE if flow fails mid-way', async () => {
    const flows = inferStatefulFlows(mockModel);
    const executedMethods: string[] = [];

    const mockRunner = {
      async execute(plan: RequestPlan): Promise<ExecutionResult> {
        executedMethods.push(plan.method);

        if (plan.method === 'POST') {
          return {
            endpointId: plan.endpointId,
            request: plan,
            response: {
              status: 201,
              statusText: 'Created',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ id: 'item_crash' }),
              truncated: false,
              byteLength: 20,
            },
            durationMs: 5,
          };
        }

        if (plan.method === 'GET') {
          // Fail on read
          return {
            endpointId: plan.endpointId,
            request: plan,
            response: {
              status: 500,
              statusText: 'Server Error',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ error: 'Crash' }),
              truncated: false,
              byteLength: 17,
            },
            durationMs: 5,
          };
        }

        if (plan.method === 'DELETE') {
          // Cleanup call executed in finally block
          return {
            endpointId: plan.endpointId,
            request: plan,
            response: {
              status: 204,
              statusText: 'No Content',
              headers: {},
              body: '',
              truncated: false,
              byteLength: 0,
            },
            durationMs: 5,
          };
        }

        throw new Error('Unexpected call');
      },
    };

    const result = await runStatefulFlow(
      flows[0]!,
      { ...baseConfig, disposableEnvironment: true },
      mockRunner,
    );

    expect(result.success).toBe(false);
    expect(result.cleanedUp).toBe(true);
    expect(executedMethods).toContain('DELETE');
  });
});
