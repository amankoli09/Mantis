import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  savePin,
  type Endpoint,
  type RegressionPin,
} from '@mantis/core';
import { executeRequest } from '@mantis/runner';
import { scanProjectWithAdapter } from '../src/framework.js';
import { testCommand } from '../src/commands/test.js';

vi.mock('../src/framework.js', () => ({
  scanProjectWithAdapter: vi.fn(),
}));

vi.mock('@mantis/runner', async (importOriginal) => ({
  ...await importOriginal<typeof import('@mantis/runner')>(),
  preflightCheck: vi.fn(async () => ({ ok: true })),
  ensureServerRunning: vi.fn(async () => ({ started: false, stop: async () => {} })),
  executeRequest: vi.fn(),
  saveSession: vi.fn(),
}));

describe('CLI regression pin safety', () => {
  let tempDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();

    tempDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'mantis-pin-safety-')
    );

    const endpoint: Endpoint = {
      id: 'GET /health',
      method: 'GET',
      path: '/health',
      effect: 'read',
      confidence: 'confirmed',
      auth: { type: 'unknown' },
      params: [],
      responses: [],
      middleware: [],
      provenance: {
        kind: 'literal',
        filePath: 'app.js',
        line: 1,
      },
    };

    const endpoints: Endpoint[] = [
      endpoint,
      {
        ...endpoint,
        id: 'GET /unknown',
        path: '/unknown',
        effect: 'unknown',
      },
      {
        ...endpoint,
        id: 'GET /uncertain',
        path: '/uncertain',
        confidence: 'uncertain',
        confidenceReason: 'MT-R005',
      },
    ];

    vi.mocked(scanProjectWithAdapter).mockResolvedValue({
      modelVersion: '1.2.0',
      project: {
        framework: 'express',
        language: 'javascript',
        root: tempDir,
      },
      endpoints,
      diagnostics: [],
    });

    vi.mocked(executeRequest).mockImplementation(async ({ plan }) => ({
      endpointId: plan.endpointId,
      request: plan,
      durationMs: 1,
      response: {
        status: 200,
        statusText: 'OK',
        headers: {},
        body: '{}',
        truncated: false,
        byteLength: 2,
      },
    }));

    for (const [index, route] of endpoints.entries()) {
      const pin: RegressionPin = {
        version: 1,
        fingerprint: String(index + 1).padStart(16, '0'),
        endpointId: route.id,
        request: {
          method: route.method,
          path: route.path,
          headers: {},
        },
        expectedBehavior: {
          ruleId: 'no-5xx-on-bad-input',
          description: 'must not return 5xx',
          assertion: 'status-not-5xx',
        },
        originalEvidence: {
          request: {
            method: route.method,
            path: route.path,
          },
          response: { status: 500 },
        },
        source: { file: 'app.js', line: 1 },
        lastKnownState: 'failing',
      };

      await savePin(tempDir, pin);
    }

    await fs.writeFile(
      path.join(tempDir, 'mantis.config.json'),
      JSON.stringify({
        baseUrl: 'http://127.0.0.1:3107',
        allowedEffects: ['read'],
      })
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('skips unsafe pins during dry-run', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    const code = await testCommand(tempDir, {
      config: path.join(tempDir, 'mantis.config.json'),
      pins: true,
      dryRun: true,
      json: true,
    });

    expect(code).toBe(0);

    const report = JSON.parse(
      log.mock.calls.map(args => args.join(' ')).join('\n')
    );

    expect(report.pins).toEqual(expect.arrayContaining([
      expect.objectContaining({
        endpointId: 'GET /health',
        status: 'planned',
      }),
      expect.objectContaining({
        endpointId: 'GET /unknown',
        status: expect.stringContaining('skipped'),
      }),
      expect.objectContaining({
        endpointId: 'GET /uncertain',
        status: expect.stringContaining('skipped'),
      }),
    ]));

    expect(executeRequest).not.toHaveBeenCalled();
  });

  it('only executes the confirmed read-only pin', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    const code = await testCommand(tempDir, {
      config: path.join(tempDir, 'mantis.config.json'),
      pins: true,
      json: true,
    });

    expect(code).toBe(0);

    const report = JSON.parse(
      log.mock.calls.map(args => args.join(' ')).join('\n')
    );

    expect(report.summary).toMatchObject({
      total: 3,
      fixed: 1,
      skipped: 2,
    });

    expect(executeRequest).toHaveBeenCalledTimes(1);

    expect(vi.mocked(executeRequest).mock.calls[0]?.[0].plan.endpointId)
      .toBe('GET /health');
  });
});
