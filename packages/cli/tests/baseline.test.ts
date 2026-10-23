import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runCli } from '../src/cli.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');
const FIXTURES_DIR = path.resolve(REPO_ROOT, 'fixtures');

describe('mantis baseline and suppressions CLI (M3-04)', () => {
  let tempDir: string;
  let originalCwd: string;
  let stdoutChunks: string[] = [];
  let stderrChunks: string[] = [];
  let server: http.Server;
  let baseUrl: string;
  let shouldFixDebugError = false;
  let shouldTriggerNewError = false;

  beforeAll(async () => {
    // Spin up an Express test server modeled after fixtures/planted-bugs
    server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://${req.headers.host}`);

      if (url.pathname === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
      }

      if (url.pathname === '/api/users' && req.method === 'POST') {
        // Deliberate 500 error on invalid/empty input
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body || '{}');
            if (!parsed.email) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'TypeError: Cannot read property email of undefined' }));
              return;
            }
          } catch {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'SyntaxError: Invalid JSON' }));
            return;
          }
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ id: 1 }));
        });
        return;
      }

      if (url.pathname === '/api/debug-error') {
        if (shouldFixDebugError) {
          // Bug is fixed! Return clean error without stack trace
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Bad request' }));
          return;
        }
        // Deliberate stack trace leak
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error: 'Internal server error',
            stack: 'Error: Database pool connection timeout at pool.js:42\n    at Object.<anonymous> (/app/db/pool.js:42:15)',
          }),
        );
        return;
      }

      if (url.pathname === '/api/profile') {
        if (shouldTriggerNewError) {
          // Simulate a new crash
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Crash' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 1, email: 'test@example.com' }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-baseline-test-'));
    originalCwd = process.cwd();
    process.chdir(tempDir);
    stdoutChunks = [];
    stderrChunks = [];
    shouldFixDebugError = false;
    shouldTriggerNewError = false;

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

  it('criterion 5: mantis baseline create creates deterministic, byte-identical baseline file across two runs', async () => {
    const fixturePath = path.join(FIXTURES_DIR, 'planted-bugs');
    const baselineFile = path.join(tempDir, '.mantis', 'baseline.json');

    // Run 1
    const exit1 = await runCli([
      'node',
      'mantis',
      'baseline',
      'create',
      fixturePath,
      '--base-url',
      baseUrl,
      '--out',
      baselineFile,
    ]);
    expect(exit1).toBe(0);
    const content1 = await fs.readFile(baselineFile, 'utf8');

    // Run 2
    const exit2 = await runCli([
      'node',
      'mantis',
      'baseline',
      'create',
      fixturePath,
      '--base-url',
      baseUrl,
      '--out',
      baselineFile,
    ]);
    expect(exit2).toBe(0);
    const content2 = await fs.readFile(baselineFile, 'utf8');

    expect(content1).toBe(content2);

    // Verify baseline file has expected structure and findings
    const parsed = JSON.parse(content1);
    expect(parsed.version).toBe(1);
    expect(parsed.findings.length).toBeGreaterThan(0);
  });

  it('criterion 2: baselined finding does not fail mantis test, but --no-baseline fails', async () => {
    const fixturePath = path.join(FIXTURES_DIR, 'planted-bugs');
    const baselineFile = path.join(tempDir, '.mantis', 'baseline.json');

    // 1. Create baseline
    const createExit = await runCli([
      'node',
      'mantis',
      'baseline',
      'create',
      fixturePath,
      '--base-url',
      baseUrl,
      '--out',
      baselineFile,
    ]);
    expect(createExit).toBe(0);

    // 2. Run mantis test with baseline: should exit 0 because all findings are baselined
    stdoutChunks = [];
    const testExit = await runCli([
      'node',
      'mantis',
      'test',
      fixturePath,
      '--base-url',
      baseUrl,
      '--baseline',
      baselineFile,
    ]);
    expect(testExit).toBe(0);
    const output = stdoutChunks.join('\n');
    expect(output).toContain('suppressed by baseline');

    // 3. Run mantis test with --no-baseline: should report findings and fail (exit code 1)
    stdoutChunks = [];
    const noBaselineExit = await runCli([
      'node',
      'mantis',
      'test',
      fixturePath,
      '--base-url',
      baseUrl,
      '--baseline',
      baselineFile,
      '--no-baseline',
    ]);
    expect(noBaselineExit).toBe(1);
    const noBaselineOutput = stdoutChunks.join('\n');
    expect(noBaselineOutput).toContain('Findings (');
  });

  it('criterion 2: new finding after baseline creation fails mantis test', async () => {
    const fixturePath = path.join(FIXTURES_DIR, 'planted-bugs');
    const baselineFile = path.join(tempDir, '.mantis', 'baseline.json');

    // Create baseline
    await runCli([
      'node',
      'mantis',
      'baseline',
      'create',
      fixturePath,
      '--base-url',
      baseUrl,
      '--out',
      baselineFile,
    ]);

    // Now introduce a new runtime finding
    shouldTriggerNewError = true;

    stdoutChunks = [];
    const testExit = await runCli([
      'node',
      'mantis',
      'test',
      fixturePath,
      '--base-url',
      baseUrl,
      '--baseline',
      baselineFile,
      '--min-confidence',
      'low',
    ]);

    // Should fail because the new crash is not in the baseline
    expect(testExit).toBe(1);
  });

  it('criterion 3: fixed finding is reported as stale, and mantis baseline prune removes it', async () => {
    const fixturePath = path.join(FIXTURES_DIR, 'planted-bugs');
    const baselineFile = path.join(tempDir, '.mantis', 'baseline.json');

    // 1. Create baseline
    await runCli([
      'node',
      'mantis',
      'baseline',
      'create',
      fixturePath,
      '--base-url',
      baseUrl,
      '--out',
      baselineFile,
    ]);
    const originalBaseline = JSON.parse(await fs.readFile(baselineFile, 'utf8'));
    const initialFindingsCount = originalBaseline.findings.length;

    // 2. Fix the bug on /api/debug-error
    shouldFixDebugError = true;

    // 3. Run mantis test: reports stale baseline entry
    stdoutChunks = [];
    const testExit = await runCli([
      'node',
      'mantis',
      'test',
      fixturePath,
      '--base-url',
      baseUrl,
      '--baseline',
      baselineFile,
    ]);
    expect(testExit).toBe(0);
    const testOutput = stdoutChunks.join('\n');
    expect(testOutput).toContain('Stale baseline entries');
    expect(testOutput).toContain('mantis baseline prune');

    // 4. Run mantis baseline prune
    stdoutChunks = [];
    const pruneExit = await runCli([
      'node',
      'mantis',
      'baseline',
      'prune',
      fixturePath,
      '--base-url',
      baseUrl,
      '--file',
      baselineFile,
    ]);
    expect(pruneExit).toBe(0);
    const pruneOutput = stdoutChunks.join('\n');
    expect(pruneOutput).toContain('Pruned 1 stale finding');

    // 5. Verify updated baseline has 1 fewer finding
    const updatedBaseline = JSON.parse(await fs.readFile(baselineFile, 'utf8'));
    expect(updatedBaseline.findings.length).toBe(initialFindingsCount - 1);

    // 6. Prune again: should report 0 stale entries
    stdoutChunks = [];
    const pruneAgainExit = await runCli([
      'node',
      'mantis',
      'baseline',
      'prune',
      fixturePath,
      '--base-url',
      baseUrl,
      '--file',
      baselineFile,
    ]);
    expect(pruneAgainExit).toBe(0);
    expect(stdoutChunks.join('\n')).toContain('No stale entries found');
  });

  it('criterion 4: suppression without a reason is a config error', async () => {
    const fixturePath = path.join(FIXTURES_DIR, 'simple');
    const configPath = path.join(tempDir, 'mantis.config.json');

    await fs.writeFile(
      configPath,
      JSON.stringify({
        baseUrl,
        suppressions: [
          {
            rule: 'auth-enforced',
            // Reason deliberately missing!
          },
        ],
      }),
      'utf8',
    );

    stderrChunks = [];
    const exitCode = await runCli([
      'node',
      'mantis',
      'test',
      fixturePath,
      '--config',
      configPath,
    ]);

    expect(exitCode).toBe(2);
    const errOutput = stderrChunks.join('\n');
    expect(errOutput).toContain('Suppression reason is required');
  });

  it('criterion 4: expired suppression fails loudly and is reported', async () => {
    const fixturePath = path.join(FIXTURES_DIR, 'simple');
    const configPath = path.join(tempDir, 'mantis.config.json');

    await fs.writeFile(
      configPath,
      JSON.stringify({
        baseUrl,
        suppressions: [
          {
            rule: 'auth-enforced',
            reason: 'Temporary grace period expired',
            expires: '2020-01-01',
          },
        ],
      }),
      'utf8',
    );

    stderrChunks = [];
    const exitCode = await runCli([
      'node',
      'mantis',
      'test',
      fixturePath,
      '--config',
      configPath,
    ]);

    expect(exitCode).toBe(2);
    const errOutput = stderrChunks.join('\n');
    expect(errOutput).toContain('Expired suppression(s) detected');
    expect(errOutput).toContain('Temporary grace period expired');
  });

  it('mantis scan filters diagnostics against baseline and respects --no-baseline', async () => {
    const fixturePath = path.join(FIXTURES_DIR, 'router-cross-file');
    const baselineFile = path.join(tempDir, '.mantis', 'baseline.json');

    // Create baseline for scan
    await runCli([
      'node',
      'mantis',
      'baseline',
      'create',
      fixturePath,
      '--out',
      baselineFile,
    ]);

    // Run scan with baseline: diagnostics in baseline are suppressed
    stdoutChunks = [];
    const scanExit = await runCli([
      'node',
      'mantis',
      'scan',
      fixturePath,
      '--baseline',
      baselineFile,
    ]);
    expect(scanExit).toBe(0);

    // Run scan with --no-baseline: shows all diagnostics
    stdoutChunks = [];
    const scanNoBaselineExit = await runCli([
      'node',
      'mantis',
      'scan',
      fixturePath,
      '--baseline',
      baselineFile,
      '--no-baseline',
    ]);
    expect(scanNoBaselineExit).toBe(0);
  });
});
