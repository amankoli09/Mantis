import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import http from 'node:http';
import net from 'node:net';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runCli } from '../src/cli.js';
import { loadSession } from '@mantis/runner';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURES_DIR = path.resolve(__dirname, '../../../fixtures');

describe('Item 7: Target Unreachable, Error Clarity & Circuit Breaker', () => {
  let tempDir: string;
  let originalCwd: string;
  let stdoutChunks: string[] = [];
  let stderrChunks: string[] = [];

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-target-unreachable-'));
    originalCwd = process.cwd();
    process.chdir(tempDir);
    stdoutChunks = [];
    stderrChunks = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => {
      stdoutChunks.push(args.map(String).join(' '));
    });
    vi.spyOn(console, 'error').mockImplementation((...args) => {
      stderrChunks.push(args.map(String).join(' '));
    });
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    vi.restoreAllMocks();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('dead port: preflight TCP connect fails immediately, prints guidance, and exits 2', async () => {
    const fixturePath = path.join(FIXTURES_DIR, 'simple/app');
    // Port 59999 is dead
    const deadUrl = 'http://localhost:59999';

    const exitCode = await runCli([
      'node',
      'mantis',
      'test',
      fixturePath,
      '--base-url',
      deadUrl,
    ]);

    expect(exitCode).toBe(2);
    const errOutput = stderrChunks.join('\n') + '\n' + stdoutChunks.join('\n');
    expect(errOutput).toMatch(/target unreachable|connection refused|could not connect/i);
    expect(errOutput).toContain(deadUrl);
    expect(errOutput).toMatch(/start your server.*rerun|server is running/i);
  });

  it('preflight: succeeds when server is bound strictly to 127.0.0.1 with baseUrl http://localhost:PORT', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });

    const port = (server.address() as net.AddressInfo).port;
    const fixturePath = path.join(FIXTURES_DIR, 'simple/app');

    try {
      const exitCode = await runCli([
        'node',
        'mantis',
        'test',
        fixturePath,
        '--base-url',
        `http://localhost:${port}`,
      ]);

      // Should have connected and run tests (exitCode 0 or 1 depending on oracle/findings, but NOT exit 2 preflight error)
      expect(exitCode).not.toBe(2);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('preflight: is skipped during --dry-run (dry-run stays fully offline)', async () => {
    const fixturePath = path.join(FIXTURES_DIR, 'simple/app');
    const deadUrl = 'http://localhost:59998';

    const exitCode = await runCli([
      'node',
      'mantis',
      'test',
      fixturePath,
      '--dry-run',
      '--base-url',
      deadUrl,
    ]);

    expect(exitCode).toBe(0);
    const output = stdoutChunks.join('\n');
    expect(output).toContain('0 network requests executed');
  });

  it('reachable server answering all tests with 404/405 outputs diagnostic hint about mount prefix', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not Found' }));
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });

    const port = (server.address() as net.AddressInfo).port;
    const fixturePath = path.join(FIXTURES_DIR, 'simple/app');

    try {
      await runCli([
        'node',
        'mantis',
        'test',
        fixturePath,
        '--base-url',
        `http://127.0.0.1:${port}`,
      ]);

      const output = stdoutChunks.join('\n') + '\n' + stderrChunks.join('\n');
      expect(output).toMatch(/all endpoints returned 404|mount prefix|base path/i);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('records timeout error with structured error kind "timeout"', async () => {
    const server = http.createServer(() => {
      // Hang without responding to cause timeout
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });

    const port = (server.address() as net.AddressInfo).port;
    const fixturePath = path.join(FIXTURES_DIR, 'simple/app');

    // Create custom config with very short timeout
    const configPath = path.join(tempDir, 'mantis.config.json');
    await fs.writeFile(
      configPath,
      JSON.stringify({
        baseUrl: `http://127.0.0.1:${port}`,
        allowedEffects: ['read'],
        limits: {
          timeoutMs: 300,
          concurrency: 1,
          maxRequests: 1,
        },
      }),
      'utf-8',
    );

    try {
      await runCli([
        'node',
        'mantis',
        'test',
        fixturePath,
        '--config',
        configPath,
        '--json',
        '--out',
        path.join(tempDir, 'report.json'),
      ]);

      const reportContent = await fs.readFile(path.join(tempDir, 'report.json'), 'utf-8');
      const report = JSON.parse(reportContent);
      const timedOutResult = (report.results as Array<{ status: string; error?: { kind: string } }>).find(
        (r) => r.status === 'failed' || r.status === 'not-run'
      );
      expect(timedOutResult).toBeDefined();
      expect(timedOutResult?.error).toBeDefined();
      expect(timedOutResult?.error?.kind).toBe('timeout');
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('circuit breaker: halts after consecutive network failures, reports first/last, marks rest not-run, exits 2', async () => {
    let requestCount = 0;
    const server = http.createServer((req, res) => {
      requestCount++;
      if (requestCount === 1) {
        // First request succeeds
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
      } else {
        // Subsequent requests abruptly close connection to trigger connection-reset
        req.socket.destroy();
      }
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });

    const port = (server.address() as net.AddressInfo).port;
    const fixturePath = path.join(FIXTURES_DIR, 'simple/app');

    const configPath = path.join(tempDir, 'mantis.config.json');
    await fs.writeFile(
      configPath,
      JSON.stringify({
        baseUrl: `http://127.0.0.1:${port}`,
        allowedEffects: ['read'],
        pathParamSamples: { id: '1' },
        limits: {
          concurrency: 1,
          maxConsecutiveFailures: 2,
        },
      }),
      'utf-8',
    );

    try {
      const exitCode = await runCli([
        'node',
        'mantis',
        'test',
        fixturePath,
        '--config',
        configPath,
      ]);

      expect(exitCode).toBe(2);
      const output = stdoutChunks.join('\n') + '\n' + stderrChunks.join('\n');
      expect(output).toMatch(/circuit breaker/i);
      expect(output).toMatch(/last responsive request/i);
      expect(output).toMatch(/first failing request/i);
      expect(output).toMatch(/not run/i);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('backward compatibility: loads legacy session v1 with string error, reports and replays pins', async () => {
    const legacySessionPath = path.join(
      FIXTURES_DIR,
      'legacy-session/.mantis/sessions/legacy-session-v1.json',
    );

    // 1. loadSession from @mantis/runner should cleanly parse without schema rejection
    const session = await loadSession(legacySessionPath);
    expect(session.meta.sessionId).toBe('legacy-session-v1');
    expect(session.requests[0]?.error).toEqual({
      kind: 'other',
      message: 'fetch failed: ECONNREFUSED',
    });

    // 2. mantis report command on legacy session (exits 1 because session records failure/error, but does not crash)
    const reportExitCode = await runCli([
      'node',
      'mantis',
      'report',
      legacySessionPath,
    ]);
    expect(reportExitCode).toBe(1);
    const reportOutput = stdoutChunks.join('\n');
    expect(reportOutput).toContain('Mantis Session Replay');
    expect(reportOutput).toContain('legacy-session-v1');

    // 3. mantis test --pins on legacy fixture
    const legacyFixturePath = path.join(FIXTURES_DIR, 'legacy-session');
    stdoutChunks = [];
    const pinsExitCode = await runCli([
      'node',
      'mantis',
      'test',
      legacyFixturePath,
      '--pins',
      '--dry-run',
      '--base-url',
      'http://localhost:3000',
    ]);
    expect(pinsExitCode).toBe(0);
    const pinsOutput = stdoutChunks.join('\n');
    expect(pinsOutput).toContain('Regression Pins');
  });
});
