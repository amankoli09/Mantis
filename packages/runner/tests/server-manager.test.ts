import { promises as fs } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  detectServerCommand,
  ensureServerRunning,
  isServerReachable,
} from '../src/server-manager.js';

describe('server-manager', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs) {
      await fs.rm(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('probes whether a server is reachable', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const url = `http://127.0.0.1:${addr.port}`;

    try {
      expect(await isServerReachable(url)).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    expect(await isServerReachable(url, 200)).toBe(false);
  });

  it('detects server commands from package.json and frameworks', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-srv-'));
    tempDirs.push(dir);

    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'demo', scripts: { dev: 'node index.js' } }),
    );
    expect(await detectServerCommand(dir, 'express')).toEqual({
      command: 'npm',
      args: ['run', 'dev'],
      cwd: dir,
    });

    const pyDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-py-'));
    tempDirs.push(pyDir);
    expect(await detectServerCommand(pyDir, 'fastapi', 8000)).toEqual({
      command: 'uvicorn',
      args: ['main:app', '--port', '8000'],
      cwd: pyDir,
    });
    expect(await detectServerCommand(pyDir, 'go', 8080)).toEqual({
      command: 'go',
      args: ['run', '.'],
      cwd: pyDir,
    });
  });

  it('auto-starts and stops a Node server when not already running', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-autostart-'));
    tempDirs.push(dir);

    // Find a free port
    const probe = http.createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const port = (probe.address() as { port: number }).port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));

    await fs.writeFile(
      path.join(dir, 'server.mjs'),
      `import http from 'node:http';
const s = http.createServer((req, res) => { res.end('ok'); });
s.listen(Number(process.env.PORT), '127.0.0.1');
`,
    );
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'autostart-test', main: 'server.mjs' }),
    );

    const baseUrl = `http://127.0.0.1:${port}`;
    expect(await isServerReachable(baseUrl, 200)).toBe(false);

    const managed = await ensureServerRunning({
      projectRoot: dir,
      baseUrl,
      framework: 'express',
      timeoutMs: 10000,
    });

    expect(managed.started).toBe(true);
    expect(await isServerReachable(baseUrl)).toBe(true);

    await managed.stop();
    // Give OS a moment to release the socket
    await new Promise((r) => setTimeout(r, 150));
    expect(await isServerReachable(baseUrl, 200)).toBe(false);
  });
});
