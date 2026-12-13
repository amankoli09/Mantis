import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import net from 'node:net';
import path from 'node:path';

export interface ServerCommand {
  command: string;
  args: string[];
  cwd: string;
}

export interface EnsureServerOptions {
  projectRoot: string;
  baseUrl: string;
  framework?: string;
  command?: string;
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

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Infers a server start command from the project layout and framework.
 */
export async function detectServerCommand(
  projectRoot: string,
  framework?: string,
  port = 3000,
): Promise<ServerCommand | null> {
  const pkgPath = path.join(projectRoot, 'package.json');
  if (await fileExists(pkgPath)) {
    try {
      const pkg = JSON.parse(await fs.readFile(pkgPath, 'utf8')) as {
        scripts?: Record<string, string>;
        main?: string;
      };
      if (pkg.scripts?.dev) {
        return { command: 'npm', args: ['run', 'dev'], cwd: projectRoot };
      }
      if (pkg.scripts?.start) {
        return { command: 'npm', args: ['start'], cwd: projectRoot };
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

/**
 * Ensures a target server is listening at `baseUrl`.
 * If not already running, spawns the detected (or configured) server command,
 * waits until it accepts connections, and returns a `stop()` handle.
 */
export async function ensureServerRunning(options: EnsureServerOptions): Promise<ManagedServer> {
  const { projectRoot, baseUrl, framework, command: customCommand, timeoutMs = 15000 } = options;

  if (await isServerReachable(baseUrl)) {
    return { started: false, stop: async () => {} };
  }

  let port = 3000;
  try {
    const parsed = new URL(baseUrl);
    if (parsed.port) port = Number(parsed.port);
  } catch {
    // Keep default 3000
  }

  let spec: ServerCommand | null = null;
  if (customCommand) {
    const parts = customCommand.trim().split(/\s+/);
    if (parts[0]) {
      spec = { command: parts[0], args: parts.slice(1), cwd: projectRoot };
    }
  } else {
    spec = await detectServerCommand(projectRoot, framework, port);
  }

  if (!spec) {
    return { started: false, stop: async () => {} };
  }

  const child: ChildProcess = spawn(spec.command, spec.args, {
    cwd: spec.cwd,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: String(port),
    },
  });

  let stderrTail = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000);
  });

  let exited = false;
  let exitCode: number | null = null;
  child.once('exit', (code) => {
    exited = true;
    exitCode = code;
  });

  const killChild = () => {
    if (exited || !child.pid) return;
    try {
      if (process.platform !== 'win32') {
        process.kill(-child.pid, 'SIGTERM');
      } else {
        child.kill('SIGTERM');
      }
    } catch {
      // Process may already be gone
    }
  };

  const onSignal = () => killChild();
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  process.once('exit', onSignal);

  const stop = async () => {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    process.off('exit', onSignal);
    killChild();
  };

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (exited) {
      await stop();
      throw new Error(
        `Auto-started server "${spec.command} ${spec.args.join(' ')}" exited with code ${exitCode ?? 'unknown'}.\n${stderrTail}`,
      );
    }
    if (await isServerReachable(baseUrl, 250)) {
      return {
        started: true,
        command: `${spec.command} ${spec.args.join(' ')}`.trim(),
        stop,
      };
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  await stop();
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for server "${spec.command} ${spec.args.join(' ')}" at ${baseUrl}.\n${stderrTail}`,
  );
}
