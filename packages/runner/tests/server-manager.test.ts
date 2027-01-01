import { promises as fs } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  detectServerCommand,
  effectivePort,
  ensureServerRunning,
  isServerReady,
  isServerReachable,
  parseCommandLine,
} from '../src/server-manager.js';

async function findFreePort(): Promise<number> {
  const probe = http.createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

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

  it('uses the declared package manager before lockfiles, then falls back to lockfiles', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-manager-'));
    tempDirs.push(dir);
    const pkg = path.join(dir, 'package.json');
    await fs.writeFile(pkg, JSON.stringify({ scripts: { dev: 'node server.js' } }));
    await fs.writeFile(path.join(dir, 'pnpm-lock.yaml'), '');
    expect(await detectServerCommand(dir, 'express')).toEqual({ command: 'pnpm', args: ['run', 'dev'], cwd: dir });
    await fs.writeFile(pkg, JSON.stringify({ packageManager: 'yarn@4.0.0', scripts: { start: 'node server.js' } }));
    expect(await detectServerCommand(dir, 'express')).toEqual({ command: 'yarn', args: ['run', 'start'], cwd: dir });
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

  it('parses quoted command lines and derives the effective port from baseUrl', () => {
    expect(parseCommandLine('node "my server.js" --flag \'a b\'')).toEqual([
      'node',
      'my server.js',
      '--flag',
      'a b',
    ]);
    expect(parseCommandLine('  npm   run   start  ')).toEqual(['npm', 'run', 'start']);
    expect(effectivePort('http://127.0.0.1:4123')).toBe(4123);
    expect(effectivePort('http://127.0.0.1')).toBe(80);
    expect(effectivePort('https://127.0.0.1')).toBe(443);
  });

  it('fails clearly when the server is unreachable and autoStart is disabled', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-noauto-'));
    tempDirs.push(dir);
    const port = await findFreePort();

    await expect(
      ensureServerRunning({
        projectRoot: dir,
        baseUrl: `http://127.0.0.1:${port}`,
        autoStart: false,
      }),
    ).rejects.toThrow(/server\.autoStart is disabled/);
  });

  it('fails clearly when no start command can be detected', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-nodetect-'));
    tempDirs.push(dir);
    const port = await findFreePort();

    await expect(
      ensureServerRunning({
        projectRoot: dir,
        baseUrl: `http://127.0.0.1:${port}`,
      }),
    ).rejects.toThrow(/no start command could be detected/);
  });

  it('waits for readyPath to return a non-5xx response when configured', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-ready-'));
    tempDirs.push(dir);
    const port = await findFreePort();

    await fs.writeFile(
      path.join(dir, 'server.mjs'),
      `import http from 'node:http';
let ready = false;
setTimeout(() => { ready = true; }, 300);
http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(ready ? 200 : 503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ready }));
    return;
  }
  res.writeHead(200);
  res.end('ok');
}).listen(Number(process.env.PORT), '127.0.0.1');
`,
    );
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'ready-test', main: 'server.mjs' }),
    );

    const baseUrl = `http://127.0.0.1:${port}`;
    const managed = await ensureServerRunning({
      projectRoot: dir,
      baseUrl,
      readyPath: '/health',
      timeoutMs: 10000,
    });

    try {
      expect(managed.started).toBe(true);
      expect(await isServerReady(baseUrl, '/health')).toBe(true);
    } finally {
      await managed.stop();
    }
  });

  it('supports a custom quoted command, cwd, and extra environment variables', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-custom-'));
    tempDirs.push(dir);
    const nested = path.join(dir, 'nested');
    await fs.mkdir(nested);
    const port = await findFreePort();

    await fs.writeFile(
      path.join(nested, 'my server.mjs'),
      `import http from 'node:http';
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end(process.env.GREETING ?? 'missing');
}).listen(Number(process.env.PORT), '127.0.0.1');
`,
    );
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'custom-test' }));

    const baseUrl = `http://127.0.0.1:${port}`;
    const managed = await ensureServerRunning({
      projectRoot: dir,
      baseUrl,
      command: 'node "my server.mjs"',
      cwd: 'nested',
      env: { GREETING: 'hello-mantis' },
      timeoutMs: 10000,
    });

    try {
      expect(managed.started).toBe(true);
      const response = await fetch(baseUrl);
      expect(await response.text()).toBe('hello-mantis');
    } finally {
      await managed.stop();
    }
  });

  it('reports the command and stderr tail when the server exits early', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-exit-'));
    tempDirs.push(dir);
    const port = await findFreePort();

    await fs.writeFile(path.join(dir, 'crash.mjs'), `console.error('boom-stderr-marker'); process.exit(1);\n`);
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'exit-test', main: 'crash.mjs' }),
    );

    await expect(
      ensureServerRunning({
        projectRoot: dir,
        baseUrl: `http://127.0.0.1:${port}`,
        timeoutMs: 5000,
      }),
    ).rejects.toThrow(/boom-stderr-marker/);
  });

  it('reuses an already running server and leaves it untouched', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-reuse-'));
    tempDirs.push(dir);
    const server = http.createServer((_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const managed = await ensureServerRunning({
        projectRoot: dir,
        baseUrl,
        autoStart: false,
        command: 'node should-not-run.js',
        timeoutMs: 1000,
      });
      expect(managed.started).toBe(false);
      await managed.stop();
      expect(await isServerReachable(baseUrl)).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it.skipIf(process.platform === 'win32')('stops descendants even when the parent exits first', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-group-'));
    tempDirs.push(dir);
    const port = await findFreePort();
    await fs.writeFile(path.join(dir, 'child.mjs'),
      `import http from 'node:http';
process.on('SIGTERM', () => {});
http.createServer((req, res) => res.end('ok')).listen(Number(process.env.PORT), '127.0.0.1');`);
    await fs.writeFile(path.join(dir, 'parent.mjs'),
      `import { spawn } from 'node:child_process';
spawn(process.execPath, ['child.mjs'], { stdio: 'ignore' });
setInterval(() => {}, 1000);`);
    const baseUrl = `http://127.0.0.1:${port}`;
    const managed = await ensureServerRunning({ projectRoot: dir, baseUrl, command: 'node parent.mjs', timeoutMs: 5000 });
    try {
      expect(await isServerReachable(baseUrl)).toBe(true);
    } finally {
      await managed.stop();
    }
    expect(await isServerReachable(baseUrl)).toBe(false);
  });

  it('never auto-starts remote targets', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-remote-'));
    tempDirs.push(dir);

    const managed = await ensureServerRunning({
      projectRoot: dir,
      baseUrl: 'https://api.example.com:443',
      command: 'node should-not-run.js',
      timeoutMs: 1000,
    });
    expect(managed.started).toBe(false);
    await managed.stop();
  });
});
