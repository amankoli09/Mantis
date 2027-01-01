import { spawn, type ChildProcess } from 'node:child_process';
import spawnPortable from 'cross-spawn';
import { promises as fs } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { validateBaseUrl } from './safety.js';

export interface ServerCommand {
  command: string;
  args: string[];
  cwd: string;
}

export interface EnsureServerOptions {
  projectRoot: string;
  baseUrl: string;
  framework?: string;
  /** Set to false to never spawn a server; an unreachable target fails with a clear error instead. */
  autoStart?: boolean;
  /** Custom start command (quote-aware, e.g. `node "my server.js"`). Overrides auto-detection. */
  command?: string;
  /** Working directory for the start command, resolved relative to projectRoot. */
  cwd?: string;
  /** Extra environment variables for the spawned server. PORT is derived from baseUrl unless overridden here. */
  env?: Record<string, string>;
  /** Optional HTTP path (e.g. "/health") polled until it returns a non-5xx response. */
  readyPath?: string;
  timeoutMs?: number;
}

export interface ManagedServer {
  started: boolean;
  command?: string;
  stop: () => Promise<void>;
}

/**
 * Probes whether a TCP server is listening at the given baseUrl.
 */
export async function isServerReachable(baseUrl: string, timeoutMs = 500): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return false;
  }

  const host = parsed.hostname || '127.0.0.1';
  const port = parsed.port
    ? Number(parsed.port)
    : parsed.protocol === 'https:'
      ? 443
      : 80;

  if (!Number.isFinite(port) || port <= 0) return false;

  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const done = (reachable: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(reachable);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

/**
 * Probes whether the server at baseUrl is accepting requests.
 * When readyPath is provided, performs an HTTP GET against it and treats any
 * non-5xx response as ready; otherwise falls back to a TCP reachability probe.
 */
export async function isServerReady(
  baseUrl: string,
  readyPath?: string,
  timeoutMs = 1000,
): Promise<boolean> {
  if (!readyPath) {
    return isServerReachable(baseUrl, timeoutMs);
  }

  let url: string;
  try {
    url = new URL(
      `${baseUrl.replace(/\/$/, '')}/${readyPath.replace(/^\//, '')}`,
    ).toString();
  } catch {
    return false;
  }

  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    try {
      await response.arrayBuffer();
    } catch {
      // Body may be empty or already closed; status is all we need.
    }
    return response.status < 500;
  } catch {
    return false;
  }
}

/**
 * Splits a command string into argv tokens, honoring single and double quotes
 * (and backslash escapes inside double quotes).
 */
export function parseCommandLine(input: string): string[] {
  const args: string[] = [];
  let current = '';
  let hasToken = false;
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < input.length) {
        current += input[++i];
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
    } else if (/\s/.test(ch)) {
      if (hasToken) {
        args.push(current);
        current = '';
        hasToken = false;
      }
    } else {
      current += ch;
      hasToken = true;
    }
  }
  if (hasToken) args.push(current);
  return args;
}

/**
 * Returns the effective port for a baseUrl (explicit port, or protocol default).
 */
export function effectivePort(baseUrl: string): number {
  try {
    const parsed = new URL(baseUrl);
    if (parsed.port) {
      const port = Number(parsed.port);
      if (Number.isFinite(port) && port > 0) return port;
    }
    return parsed.protocol === 'https:' ? 443 : 80;
  } catch {
    return 3000;
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function packageManagerFor(projectRoot: string, declaration?: string): Promise<string> {
  const declared = declaration?.match(/^(npm|pnpm|yarn|bun)@/)?.[1];
  if (declared) return declared;
  if (await fileExists(path.join(projectRoot, 'pnpm-lock.yaml'))) return 'pnpm';
  if (await fileExists(path.join(projectRoot, 'yarn.lock'))) return 'yarn';
  if (await fileExists(path.join(projectRoot, 'bun.lock')) || await fileExists(path.join(projectRoot, 'bun.lockb'))) return 'bun';
  return 'npm';
}

/**
 * Infers a server start command from the project layout and framework.
 */
export async function detectServerCommand(
  projectRoot: string,
  framework?: string,
  port = 3000,
): Promise<ServerCommand | null> {
  if (framework === 'aspnet') return { command: 'dotnet', args: ['run', '--no-launch-profile', '--urls', `http://127.0.0.1:${port}`], cwd: projectRoot };
  if (framework === 'laravel' && await fileExists(path.join(projectRoot, 'artisan'))) {
    return { command: 'php', args: ['artisan', 'serve', '--host=127.0.0.1', `--port=${port}`], cwd: projectRoot };
  }
  if (framework === 'rails') return { command: 'bundle', args: ['exec', 'rails', 'server', '-b', '127.0.0.1', '-p', String(port)], cwd: projectRoot };
  const pkgPath = path.join(projectRoot, 'package.json');
  if (await fileExists(pkgPath)) {
    try {
      const pkg = JSON.parse(await fs.readFile(pkgPath, 'utf8')) as {
        scripts?: Record<string, string>;
        main?: string;
        packageManager?: string;
      };
      const manager = await packageManagerFor(projectRoot, pkg.packageManager);
      if (pkg.scripts?.dev) {
        return { command: manager, args: ['run', 'dev'], cwd: projectRoot };
      }
      if (pkg.scripts?.start) {
        return { command: manager, args: ['run', 'start'], cwd: projectRoot };
      }
      if (pkg.main) {
        const isTs = pkg.main.endsWith('.ts') || pkg.main.endsWith('.mts');
        return isTs
          ? { command: 'npx', args: ['tsx', pkg.main], cwd: projectRoot }
          : { command: 'node', args: [pkg.main], cwd: projectRoot };
      }
    } catch {
      // Ignore invalid package.json
    }
  }

  if (framework === 'fastapi') {
    const appMain = (await fileExists(path.join(projectRoot, 'app', 'main.py')))
      ? 'app.main:app'
      : 'main:app';
    return { command: 'uvicorn', args: [appMain, '--port', String(port)], cwd: projectRoot };
  }
  if (framework === 'flask') {
    return { command: 'flask', args: ['run', '--port', String(port)], cwd: projectRoot };
  }
  if (framework === 'django') {
    return { command: 'python', args: ['manage.py', 'runserver', String(port)], cwd: projectRoot };
  }
  if (framework === 'go') {
    return { command: 'go', args: ['run', '.'], cwd: projectRoot };
  }
  if (framework === 'spring') {
    if (await fileExists(path.join(projectRoot, 'mvnw'))) {
      return { command: './mvnw', args: ['spring-boot:run'], cwd: projectRoot };
    }
    if (await fileExists(path.join(projectRoot, 'gradlew'))) {
      return { command: './gradlew', args: ['bootRun'], cwd: projectRoot };
    }
  }

  return null;
}

function isLocalTarget(baseUrl: string): boolean {
  try {
    validateBaseUrl(baseUrl, false);
    return true;
  } catch {
    return false;
  }
}

/**
 * Ensures a target server is listening at `baseUrl`.
 * If not already running, spawns the configured (or auto-detected) server command,
 * waits until it is ready, and returns a `stop()` handle that terminates the process group.
 * Remote targets are never auto-started; callers should use the regular preflight check.
 */
export async function ensureServerRunning(options: EnsureServerOptions): Promise<ManagedServer> {
  const {
    projectRoot,
    baseUrl,
    framework,
    autoStart = true,
    command: customCommand,
    cwd: customCwd,
    env: extraEnv,
    readyPath,
    timeoutMs = 15000,
  } = options;

  if (!isLocalTarget(baseUrl)) {
    return { started: false, stop: async () => {} };
  }

  if (await isServerReady(baseUrl, readyPath, 500)) {
    return { started: false, stop: async () => {} };
  }

  if (autoStart === false) {
    throw new Error(
      `No server is listening at ${baseUrl} and server.autoStart is disabled. Start your server first or set "server.autoStart": true in mantis.config.json.`,
    );
  }

  const port = effectivePort(baseUrl);

  let spec: ServerCommand | null = null;
  if (customCommand) {
    const parts = parseCommandLine(customCommand);
    if (parts.length === 0) {
      throw new Error('server.command is empty. Provide a command such as "npm run start".');
    }
    spec = { command: parts[0]!, args: parts.slice(1), cwd: projectRoot };
  } else {
    spec = await detectServerCommand(projectRoot, framework, port);
  }

  if (!spec) {
    throw new Error(
      `No server is listening at ${baseUrl} and no start command could be detected for this project. Start your server manually or set "server.command" in mantis.config.json.`,
    );
  }

  if (customCwd) {
    spec = { ...spec, cwd: path.resolve(projectRoot, customCwd) };
  }

  const renderedCommand = `${spec.command} ${spec.args.join(' ')}`.trim();
  const child: ChildProcess = spawnPortable(spec.command, spec.args, {
    cwd: spec.cwd,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'ignore', 'pipe'],
    env: {
      ...process.env,
      PORT: String(port),
      ...extraEnv,
    },
  });

  let stderrTail = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000);
  });

  let exited = false;
  let exitCode: number | null = null;
  let exitSignal: NodeJS.Signals | null = null;
  let spawnError: Error | undefined;
  child.once('error', (err) => {
    spawnError = err;
    exited = true;
  });
  child.once('exit', (code, signal) => {
    exited = true;
    exitCode = code;
    exitSignal = signal;
  });

  let windowsTermination: Promise<void> | undefined;
  const killChild = (signal: NodeJS.Signals = 'SIGTERM') => {
    if (!child.pid) return;
    try {
      if (process.platform !== 'win32') {
        process.kill(-child.pid, signal);
      } else {
        // Windows shims can spawn a separate process tree. Terminate only the
        // tree created for this managed server, including its descendants.
        windowsTermination ??= new Promise<void>((resolve) => {
          const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
          killer.once('error', () => { child.kill(signal); resolve(); });
          killer.once('close', (code) => { if (code !== 0) child.kill(signal); resolve(); });
        });
      }
    } catch {
      // Process may already be gone
    }
  };

  const onSignal = () => killChild();
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  process.once('exit', onSignal);

  const groupAlive = (): boolean => {
    if (!child.pid) return false;
    if (process.platform === 'win32') return !exited;
    try {
      process.kill(-child.pid, 0);
      return true;
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === 'EPERM';
    }
  };

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    process.off('exit', onSignal);
    killChild('SIGTERM');
    if (windowsTermination) await windowsTermination;
    const deadline = Date.now() + 1000;
    while (groupAlive() && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    if (groupAlive()) {
      killChild('SIGKILL');
      const killDeadline = Date.now() + 500;
      while (groupAlive() && Date.now() < killDeadline) {
        await new Promise((r) => setTimeout(r, 25));
      }
    }
  };

  const formatFailure = (reason: string): string => {
    const tail = stderrTail.trim();
    return `${reason}\nCommand: ${renderedCommand} (cwd: ${spec!.cwd})${tail ? `\nServer output:\n${tail}` : ''}`;
  };

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (exited) {
      await stop();
      if (spawnError) {
        throw new Error(
          formatFailure(`Failed to start server "${renderedCommand}": ${spawnError.message}`),
        );
      }
      const hint =
        exitCode === 0
          ? '\nHint: The process exited cleanly without listening. If your app exports the server without calling listen(), set "server.command" in mantis.config.json to a script that starts it.'
          : '';
      throw new Error(
        formatFailure(
          `Auto-started server "${renderedCommand}" exited before becoming ready (exit code ${exitCode ?? 'unknown'}${exitSignal ? `, signal ${exitSignal}` : ''}).${hint}`,
        ),
      );
    }
    if (await isServerReady(baseUrl, readyPath, 250)) {
      return { started: true, command: renderedCommand, stop };
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  await stop();
  throw new Error(
    formatFailure(`Timed out after ${timeoutMs}ms waiting for server "${renderedCommand}" at ${baseUrl}.`),
  );
}
