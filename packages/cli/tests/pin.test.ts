import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import http from 'node:http';
import { runCli } from '../src/cli.js';
import { loadAllPins, savePin, type RegressionPin } from '@mantis/core';

describe('M3-09: CLI Regression Pins Integration', () => {
  let tempDir: string;
  let server: http.Server;
  let baseUrl: string;
  let bugFixed = false;
  let bugReintroduced = false;
  let routeRemoved = false;
  let stdoutChunks: string[] = [];
  let stderrChunks: string[] = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');

      if (url.pathname === '/api/divide') {
        if (routeRemoved) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Not Found' }));
          return;
        }

        // Parse query param divisor
        const divisor = url.searchParams.get('divisor');
        if (divisor === '0') {
          if (bugFixed && !bugReintroduced) {
            // Bug fixed: clean 400 Bad Request
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Cannot divide by zero' }));
            return;
          }

          // Bug present / reintroduced: crash 500
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Division by zero crash', stack: 'Fake stack' }));
          return;
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ result: 10 }));
        return;
      }

      if (url.pathname === '/api/write-item' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });

    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-pin-cli-'));
    bugFixed = false;
    bugReintroduced = false;
    routeRemoved = false;
    stdoutChunks = [];
    stderrChunks = [];

    // Create a mini Express project in tempDir
    const appJs = `
const express = require('express');
const app = express();

app.get('/api/divide', (req, res) => {
  const divisor = req.query.divisor;
  res.json({ ok: true });
});

app.post('/api/write-item', (req, res) => {
  res.json({ created: true });
});

module.exports = app;
`;
    await fs.writeFile(path.join(tempDir, 'app.js'), appJs, 'utf-8');

    // Create mantis.config.json
    const config = {
      baseUrl,
      allowedEffects: ['read'],
    };
    await fs.writeFile(
      path.join(tempDir, 'mantis.config.json'),
      JSON.stringify(config, null, 2),
      'utf-8',
    );

    // Mock console.log and console.error
    vi.spyOn(console, 'log').mockImplementation((...args) => {
      stdoutChunks.push(args.map(String).join(' '));
    });
    vi.spyOn(console, 'error').mockImplementation((...args) => {
      stderrChunks.push(args.map(String).join(' '));
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('full pin lifecycle: pin -> still-failing -> fix -> fixed -> reintroduce -> regressed (exit 1)', async () => {
    // 1. Plant a session with a 500 finding on /api/divide
    const sessionsDir = path.join(tempDir, '.mantis/sessions');
    await fs.mkdir(sessionsDir, { recursive: true });

    const sessionData = {
      meta: {
        sessionId: 'test-session-1234',
        createdAt: '2026-10-23T00:00:00.000Z',
        durationMs: 50,
        targetBaseUrl: baseUrl,
        toolVersion: '0.1.0',
      },
      config: {
        baseUrl,
        allowedEffects: ['read'],
        limits: { timeoutMs: 5000, maxResponseBytes: 1048576, maxRequests: 50, concurrency: 5, retries: 0 },
        skip: [],
        allowRemote: false,
        followRedirects: false,
        probePaths: [],
        suppressions: [],
        public: [],
      },
      requests: [
        {
          endpointId: 'GET /api/divide',
          durationMs: 10,
          request: {
            endpointId: 'GET /api/divide',
            method: 'GET',
            url: `${baseUrl}/api/divide?divisor=0`,
            headers: {
              authorization: 'Bearer super-secret-token',
            },
            effect: 'read',
          },
          response: {
            status: 500,
            statusText: 'Internal Server Error',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ error: 'Division by zero crash' }),
            truncated: false,
            byteLength: 40,
          },
        },
      ],
      skips: [],
    };

    const sessionFile = path.join(sessionsDir, 'test-session-1234.json');
    await fs.writeFile(sessionFile, JSON.stringify(sessionData, null, 2), 'utf-8');

    // 2. Pin the finding using `mantis pin`
    const originalCwd = process.cwd();
    process.chdir(tempDir);
    try {
      const pinExitCode = await runCli(['node', 'mantis', 'pin', '--all']);
      expect(pinExitCode).toBe(0);

      const pins = await loadAllPins(tempDir);
      expect(pins).toHaveLength(1);
      const pin = pins[0];
      expect(pin.endpointId).toBe('GET /api/divide');
      expect(pin.lastKnownState).toBe('failing');

      // Acceptance criterion: pins never contain secrets
      const rawPin = await fs.readFile(path.join(tempDir, '.mantis/pins', `${pin.fingerprint}.json`), 'utf-8');
      expect(rawPin).not.toContain('super-secret-token');
      expect(rawPin).toContain('{{AUTH_TOKEN}}');

      // 3. Replay with bug still present: reports still-failing
      stdoutChunks = [];
      const stillFailingExitCode = await runCli([
        'node',
        'mantis',
        'test',
        tempDir,
        '--pins',
        '--base-url',
        baseUrl,
      ]);
      expect(stillFailingExitCode).toBe(0);
      const stillFailingOutput = stdoutChunks.join('\n');
      expect(stillFailingOutput).toContain('STILL FAILING');
      expect(stillFailingOutput).toContain('Bug still present');

      // 4. Fix the bug on server: replay reports fixed!
      bugFixed = true;
      stdoutChunks = [];
      const fixedExitCode = await runCli([
        'node',
        'mantis',
        'test',
        tempDir,
        '--pins',
        '--base-url',
        baseUrl,
      ]);
      expect(fixedExitCode).toBe(0);
      const fixedOutput = stdoutChunks.join('\n');
      expect(fixedOutput).toContain('FIXED');
      expect(fixedOutput).toContain('Fix verified');

      // Verify pin's lastKnownState is now fixed
      const reloadedPins = await loadAllPins(tempDir);
      expect(reloadedPins[0].lastKnownState).toBe('fixed');

      // 5. Reintroduce the bug on server: replay reports regressed and exits 1!
      bugReintroduced = true;
      stdoutChunks = [];
      const regressedExitCode = await runCli([
        'node',
        'mantis',
        'test',
        tempDir,
        '--pins',
        '--base-url',
        baseUrl,
      ]);
      expect(regressedExitCode).toBe(1);
      const regressedOutput = stdoutChunks.join('\n');
      expect(regressedOutput).toContain('REGRESSED');
      expect(regressedOutput).toContain('REGRESSION FAILURE');

      // 6. Prune fixed pins when clean
      bugReintroduced = false;
      await runCli(['node', 'mantis', 'test', tempDir, '--pins', '--base-url', baseUrl]);
      const pruneExitCode = await runCli(['node', 'mantis', 'pin', 'prune']);
      expect(pruneExitCode).toBe(0);

      const pinsAfterPrune = await loadAllPins(tempDir);
      expect(pinsAfterPrune).toHaveLength(0);
    } finally {
      process.chdir(originalCwd);
    }
  });

  it('reports "changed" gracefully when pinned endpoint is deleted without crashing', async () => {
    // Save a pin pointing to an endpoint that does not exist in app.js
    const missingPin: RegressionPin = {
      version: 1,
      fingerprint: 'abcdef0123456789',
      endpointId: 'GET /api/removed-route',
      request: {
        method: 'GET',
        path: '/api/removed-route',
        headers: {},
      },
      expectedBehavior: {
        ruleId: 'no-5xx-on-bad-input',
        description: 'must not return 5xx',
        assertion: 'status-not-5xx',
      },
      originalEvidence: {
        request: { method: 'GET', path: '/api/removed-route' },
        response: { status: 500 },
      },
      source: { file: 'app.js', line: 1 },
      lastKnownState: 'failing',
    };
    await savePin(tempDir, missingPin);

    const originalCwd = process.cwd();
    process.chdir(tempDir);
    try {
      stdoutChunks = [];
      const exitCode = await runCli([
        'node',
        'mantis',
        'test',
        tempDir,
        '--pins',
        '--base-url',
        baseUrl,
      ]);

      expect(exitCode).toBe(0);
      const output = stdoutChunks.join('\n');
      expect(output).toContain('CHANGED');
      expect(output).toContain('no longer exists');
    } finally {
      process.chdir(originalCwd);
    }
  });

  it('enforces safety rules: skips write pin replay unless --allow-write is passed', async () => {
    const writePin: RegressionPin = {
      version: 1,
      fingerprint: '1122334455667788',
      endpointId: 'POST /api/write-item',
      request: {
        method: 'POST',
        path: '/api/write-item',
        headers: { 'content-type': 'application/json' },
        body: { name: 'test' },
      },
      expectedBehavior: {
        ruleId: 'no-5xx-on-bad-input',
        description: 'must not return 5xx',
        assertion: 'status-not-5xx',
      },
      originalEvidence: {
        request: { method: 'POST', path: '/api/write-item' },
        response: { status: 500 },
      },
      source: { file: 'app.js', line: 8 },
      lastKnownState: 'failing',
    };
    await savePin(tempDir, writePin);

    const originalCwd = process.cwd();
    process.chdir(tempDir);
    try {
      // 1. Without --allow-write -> skipped
      stdoutChunks = [];
      const skipExitCode = await runCli([
        'node',
        'mantis',
        'test',
        tempDir,
        '--pins',
        '--base-url',
        baseUrl,
      ]);
      expect(skipExitCode).toBe(0);
      expect(stdoutChunks.join('\n')).toContain('SKIPPED');
      expect(stdoutChunks.join('\n')).toContain('requires --allow-write');

      // 2. With --allow-write -> executed and verified
      stdoutChunks = [];
      const allowExitCode = await runCli([
        'node',
        'mantis',
        'test',
        tempDir,
        '--pins',
        '--base-url',
        baseUrl,
        '--allow-write',
      ]);
      expect(allowExitCode).toBe(0);
      expect(stdoutChunks.join('\n')).toContain('FIXED');
    } finally {
      process.chdir(originalCwd);
    }
  });

  it('lists, removes, and dry-runs pins cleanly', async () => {
    const pin: RegressionPin = {
      version: 1,
      fingerprint: 'aabbccddeeff0011',
      endpointId: 'GET /api/divide',
      request: {
        method: 'GET',
        path: '/api/divide',
        headers: {},
      },
      expectedBehavior: {
        ruleId: 'no-5xx-on-bad-input',
        description: 'must not return 5xx',
        assertion: 'status-not-5xx',
      },
      originalEvidence: {
        request: { method: 'GET', path: '/api/divide' },
        response: { status: 500 },
      },
      source: { file: 'app.js', line: 4 },
      lastKnownState: 'failing',
    };
    await savePin(tempDir, pin);

    const originalCwd = process.cwd();
    process.chdir(tempDir);
    try {
      // Test list
      stdoutChunks = [];
      const listCode = await runCli(['node', 'mantis', 'pin', 'list']);
      expect(listCode).toBe(0);
      expect(stdoutChunks.join('\n')).toContain('aabbccddeeff0011');
      expect(stdoutChunks.join('\n')).toContain('GET /api/divide');

      // Test dry-run
      stdoutChunks = [];
      const dryRunCode = await runCli([
        'node',
        'mantis',
        'test',
        tempDir,
        '--pins',
        '--dry-run',
        '--base-url',
        baseUrl,
      ]);
      expect(dryRunCode).toBe(0);
      expect(stdoutChunks.join('\n')).toContain('Dry Run');
      expect(stdoutChunks.join('\n')).toContain('planned');

      // Test remove
      stdoutChunks = [];
      const removeCode = await runCli(['node', 'mantis', 'pin', 'remove', 'aabbccddeeff0011']);
      expect(removeCode).toBe(0);
      const remainingPins = await loadAllPins(tempDir);
      expect(remainingPins).toHaveLength(0);
    } finally {
      process.chdir(originalCwd);
    }
  });
});
