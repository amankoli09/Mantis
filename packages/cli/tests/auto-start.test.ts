import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { runCli } from '../src/cli.js';
import { isServerReachable } from '@mantis/runner';

async function findFreePort(): Promise<number> {
  const probe = http.createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

describe('automatic target server startup', () => {
  let tempDir: string;
  let originalCwd: string;
  let stdoutChunks: string[] = [];
  let stderrChunks: string[] = [];

  async function writeProject(pkg: Record<string, unknown>): Promise<void> {
    await fs.writeFile(path.join(tempDir, 'package.json'), JSON.stringify(pkg));
    await fs.writeFile(
      path.join(tempDir, 'app.js'),
      `const express = require('express');
const app = express();
app.get('/health', (req, res) => { res.json({ status: 'ok' }); });
module.exports = app;
`,
    );
    await fs.writeFile(
      path.join(tempDir, 'server.mjs'),
      `import http from 'node:http';
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status: 'ok' }));
}).listen(Number(process.env.PORT), '127.0.0.1');
`,
    );
  }

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-autostart-cli-'));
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

  it('starts the target server automatically, runs tests, and stops it afterwards', async () => {
    await writeProject({
      name: 'auto-start-fixture',
      main: 'server.mjs',
      dependencies: { express: '^4.18.2' },
    });
    const port = await findFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    expect(await isServerReachable(baseUrl, 200)).toBe(false);

    const exitCode = await runCli(['node', 'mantis', 'test', tempDir, '--base-url', baseUrl, '--json']);

    expect(exitCode).toBe(0);
    expect(stderrChunks.join('\n')).toContain('Started target server');
    expect(stderrChunks.join('\n')).toContain('node server.mjs');
    // JSON report on stdout must not be polluted by the status line
    expect(() => JSON.parse(stdoutChunks.join('\n'))).not.toThrow();
    // Managed server process is stopped when the command returns
    await new Promise((r) => setTimeout(r, 150));
    expect(await isServerReachable(baseUrl, 200)).toBe(false);
  });

  it('uses server.command from mantis.config.json when auto-detection has nothing to run', async () => {
    await writeProject({
      name: 'custom-command-fixture',
      dependencies: { express: '^4.18.2' },
    });
    const port = await findFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    await fs.writeFile(
      path.join(tempDir, 'mantis.config.json'),
      JSON.stringify({
        baseUrl,
        server: { command: 'node server.mjs' },
      }),
    );

    const exitCode = await runCli(['node', 'mantis', 'test', tempDir, '--json']);

    expect(exitCode).toBe(0);
    expect(stderrChunks.join('\n')).toContain('Started target server (node server.mjs)');
  });

  it('fails with exit code 2 and a clear message when server.autoStart is false and nothing is listening', async () => {
    await writeProject({
      name: 'no-autostart-fixture',
      main: 'server.mjs',
      dependencies: { express: '^4.18.2' },
    });
    const port = await findFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    await fs.writeFile(
      path.join(tempDir, 'mantis.config.json'),
      JSON.stringify({
        baseUrl,
        server: { autoStart: false },
      }),
    );

    const exitCode = await runCli(['node', 'mantis', 'test', tempDir]);

    expect(exitCode).toBe(2);
    const errOutput = stderrChunks.join('\n');
    expect(errOutput).toContain('Target Unreachable');
    expect(errOutput).toMatch(/server\.autoStart is disabled/);
  });
});
