import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type { Finding } from '../src/schema/test-engine.js';
import type { Endpoint } from '../src/schema/endpoint.js';
import type { ApiModel } from '../src/schema/model.js';
import type { ExecutionResult } from '../src/schema/runner.js';
import {
  createPinFromFinding,
  serializeDeterministicPin,
  savePin,
  loadPin,
  loadAllPins,
  deletePin,
  pruneFixedPins,
  evaluatePinReplay,
  formatPinsTerminal,
  formatPinsJson,
} from '../src/index.js';

describe('M3-09: Regression Pins', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-pins-test-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  const mockFinding: Finding = {
    ruleId: 'no-5xx-on-bad-input',
    severity: 'error',
    endpointId: 'POST /api/items',
    message: 'Server returned 500 on negative quantity',
    confidence: 'high',
    source: {
      file: 'src/routes/items.js',
      line: 42,
    },
    evidence: {
      request: {
        method: 'POST',
        path: '/api/items',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer super-secret-live-jwt-token-12345',
          'x-api-key': 'LIVE_PRODUCTION_API_KEY_SECRET',
        },
        body: JSON.stringify({
          quantity: -1,
          password: 'super-sensitive-password',
        }),
      },
      response: {
        status: 500,
        headers: { 'content-type': 'application/json' },
        bodySnippet: '{"error":"Internal Server Error","details":"crash"}',
      },
    },
  };

  const mockEndpoint: Endpoint = {
    id: 'POST /api/items',
    method: 'POST',
    path: '/api/items',
    effect: 'write',
    confidence: 'confirmed',
    auth: { type: 'bearer' },
    params: [],
    responses: [],
    middleware: [],
    provenance: { kind: 'literal', filePath: 'src/routes/items.js', line: 42 },
  };

  const mockModel: ApiModel = {
    modelVersion: '1.2.0',
    project: {
      framework: 'express',
      language: 'javascript',
      root: '/tmp/test-app',
    },
    endpoints: [mockEndpoint],
    diagnostics: [],
  };

  describe('Creation and Secret Sanitization', () => {
    it('creates a RegressionPin with stable 16-hex fingerprint', () => {
      const pin = createPinFromFinding(mockFinding);

      expect(pin.version).toBe(1);
      expect(pin.fingerprint).toMatch(/^[0-9a-f]{16}$/);
      expect(pin.endpointId).toBe('POST /api/items');
      expect(pin.lastKnownState).toBe('failing');
      expect(pin.expectedBehavior.ruleId).toBe('no-5xx-on-bad-input');
      expect(pin.expectedBehavior.assertion).toBe('status-not-5xx');
    });

    it('strictly redacts credentials, JWTs, and passwords from pinned requests', () => {
      const pin = createPinFromFinding(mockFinding);

      // Verify authorization header replaced by reference template
      expect(pin.request.headers.authorization).toBe('Bearer {{AUTH_TOKEN}}');
      expect(pin.originalEvidence.request.headers?.authorization).toBe('Bearer {{AUTH_TOKEN}}');

      // Verify custom secret header redacted
      expect(pin.request.headers['x-api-key']).toBe('{{SECRET_REFERENCE}}');

      // Verify password in body payload is redacted
      const body = pin.request.body as Record<string, unknown>;
      expect(body.password).toBe('{{SECRET_REFERENCE}}');
      expect(body.quantity).toBe(-1);

      // Verify raw secrets never exist anywhere in the serialized pin string
      const serialized = serializeDeterministicPin(pin);
      expect(serialized).not.toContain('super-secret-live-jwt-token-12345');
      expect(serialized).not.toContain('LIVE_PRODUCTION_API_KEY_SECRET');
      expect(serialized).not.toContain('super-sensitive-password');
    });

    it('produces byte-stable, deterministic serialized JSON across multiple invocations', () => {
      const pin1 = createPinFromFinding(mockFinding);
      const pin2 = createPinFromFinding(mockFinding);

      const json1 = serializeDeterministicPin(pin1);
      const json2 = serializeDeterministicPin(pin2);

      expect(json1).toBe(json2);
      expect(json1.endsWith('\n')).toBe(true);
    });
  });

  describe('Persistence, Loading and Pruning', () => {
    it('saves pin to .mantis/pins/<fingerprint>.json and reloads it cleanly', async () => {
      const pin = createPinFromFinding(mockFinding);
      const savedPath = await savePin(tempDir, pin);

      expect(savedPath).toBe(path.join(tempDir, '.mantis', 'pins', `${pin.fingerprint}.json`));

      const loaded = await loadPin(savedPath);
      expect(loaded).not.toBeNull();
      expect(loaded?.fingerprint).toBe(pin.fingerprint);
      expect(loaded?.endpointId).toBe('POST /api/items');

      const allPins = await loadAllPins(tempDir);
      expect(allPins).toHaveLength(1);
      expect(allPins[0].fingerprint).toBe(pin.fingerprint);
    });

    it('deletes a pin by fingerprint', async () => {
      const pin = createPinFromFinding(mockFinding);
      await savePin(tempDir, pin);

      const deleted = await deletePin(tempDir, pin.fingerprint);
      expect(deleted).toBe(true);

      const allPins = await loadAllPins(tempDir);
      expect(allPins).toHaveLength(0);
    });

    it('prunes fixed pins while leaving active failing pins intact', async () => {
      const failingPin = createPinFromFinding(mockFinding, { lastKnownState: 'failing' });
      await savePin(tempDir, failingPin);

      const fixedFinding: Finding = {
        ...mockFinding,
        endpointId: 'GET /api/health',
      };
      const fixedPin = createPinFromFinding(fixedFinding, { lastKnownState: 'fixed' });
      await savePin(tempDir, fixedPin);

      const pinsBefore = await loadAllPins(tempDir);
      expect(pinsBefore).toHaveLength(2);

      const pruned = await pruneFixedPins(tempDir);
      expect(pruned).toEqual([fixedPin.fingerprint]);

      const pinsAfter = await loadAllPins(tempDir);
      expect(pinsAfter).toHaveLength(1);
      expect(pinsAfter[0].fingerprint).toBe(failingPin.fingerprint);
    });
  });

  describe('Lifecycle State Transitions', () => {
    it('evaluates to "still-failing" when replay returns 500 on previously failing pin', () => {
      const pin = createPinFromFinding(mockFinding, { lastKnownState: 'failing' });
      const execResult: ExecutionResult = {
        endpointId: 'POST /api/items',
        durationMs: 12,
        request: {
          endpointId: 'POST /api/items',
          method: 'POST',
          url: 'http://127.0.0.1:3000/api/items',
          effect: 'write',
          headers: {},
        },
        response: {
          status: 500,
          statusText: 'Internal Server Error',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ error: 'Crash' }),
          truncated: false,
          byteLength: 20,
        },
      };

      const result = evaluatePinReplay(pin, mockModel, execResult, { allowWrite: true });
      expect(result.state).toBe('still-failing');
      expect(result.message).toContain('Bug still present');
    });

    it('evaluates to "fixed" when replay returns 400 Bad Request on input validation fix', () => {
      const pin = createPinFromFinding(mockFinding, { lastKnownState: 'failing' });
      const execResult: ExecutionResult = {
        endpointId: 'POST /api/items',
        durationMs: 8,
        request: {
          endpointId: 'POST /api/items',
          method: 'POST',
          url: 'http://127.0.0.1:3000/api/items',
          effect: 'write',
          headers: {},
        },
        response: {
          status: 400,
          statusText: 'Bad Request',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ error: 'Quantity must be positive' }),
          truncated: false,
          byteLength: 30,
        },
      };

      const result = evaluatePinReplay(pin, mockModel, execResult, { allowWrite: true });
      expect(result.state).toBe('fixed');
      expect(result.message).toContain('Fix verified');
    });

    it('evaluates to "regressed" when replay returns 500 on previously verified fixed pin', () => {
      const pin = createPinFromFinding(mockFinding, { lastKnownState: 'fixed' });
      const execResult: ExecutionResult = {
        endpointId: 'POST /api/items',
        durationMs: 15,
        request: {
          endpointId: 'POST /api/items',
          method: 'POST',
          url: 'http://127.0.0.1:3000/api/items',
          effect: 'write',
          headers: {},
        },
        response: {
          status: 500,
          statusText: 'Internal Server Error',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ error: 'Crash again' }),
          truncated: false,
          byteLength: 25,
        },
      };

      const result = evaluatePinReplay(pin, mockModel, execResult, { allowWrite: true });
      expect(result.state).toBe('regressed');
      expect(result.message).toContain('Regression detected');
    });

    it('evaluates to "changed" without crashing when endpoint is removed or changes shape', () => {
      const pin = createPinFromFinding(mockFinding, { lastKnownState: 'failing' });
      const emptyModel: ApiModel = {
        ...mockModel,
        endpoints: [],
      };

      const result = evaluatePinReplay(pin, emptyModel);
      expect(result.state).toBe('changed');
      expect(result.message).toContain('no longer exists');
    });

    it('enforces safety rules: skips write endpoint replay when allowWrite is false', () => {
      const pin = createPinFromFinding(mockFinding, { lastKnownState: 'failing' });
      const result = evaluatePinReplay(pin, mockModel, undefined, { allowWrite: false });

      expect(result.state).toBe('skipped');
      expect(result.skipReason).toContain('requires --allow-write');
    });

    it('enforces safety rules: skips destructive endpoint replay when allowDestructive is false', () => {
      const destructiveEndpoint: Endpoint = {
        ...mockEndpoint,
        id: 'DELETE /api/items/123',
        method: 'DELETE',
        path: '/api/items/:id',
        effect: 'destructive',
      };
      const modelWithDestructive: ApiModel = {
        ...mockModel,
        endpoints: [destructiveEndpoint],
      };
      const destructiveFinding: Finding = {
        ...mockFinding,
        endpointId: 'DELETE /api/items/123',
      };
      const pin = createPinFromFinding(destructiveFinding, { lastKnownState: 'failing' });

      const result = evaluatePinReplay(pin, modelWithDestructive, undefined, {
        allowDestructive: false,
      });
      expect(result.state).toBe('skipped');
      expect(result.skipReason).toContain('requires --allow-destructive');
    });
  });

  describe('Formatters', () => {
    it('formats terminal and JSON outputs cleanly with counts and tips', () => {
      const pin = createPinFromFinding(mockFinding);
      const terminalOutput = formatPinsTerminal([
        { pin, state: 'fixed', message: 'Fix verified' },
        { pin, state: 'regressed', message: 'Regression detected' },
      ]);

      expect(terminalOutput).toContain('Mantis Regression Pin Replay');
      expect(terminalOutput).toContain('FIXED');
      expect(terminalOutput).toContain('REGRESSED');
      expect(terminalOutput).toContain('Tip: Run `mantis pin prune`');
      expect(terminalOutput).toContain('REGRESSION FAILURE');

      const jsonOutput = formatPinsJson([
        { pin, state: 'fixed', message: 'Fix verified' },
      ]);
      const parsed = JSON.parse(jsonOutput);
      expect(parsed.summary.fixed).toBe(1);
      expect(parsed.results[0].state).toBe('fixed');
    });
  });
});
