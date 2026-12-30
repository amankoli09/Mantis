import path from 'node:path';
import { promises as fs } from 'node:fs';
import {
  type ApiModel,
  type Finding,
  type TestCase,
  type Endpoint,
  BUILTIN_ORACLES,
  analyzeAuthAudit,
} from '@mantis/core';
import { detectProjectFramework, loadProjectAdapter, type ProjectFramework } from '../framework.js';
import { loadConfig, loadSession, findLatestSession } from '@mantis/runner';
import type { ProjectSummary } from './state.js';
import { loadSpecModel } from '../spec-project.js';

const FRAMEWORK_LABELS: Record<ProjectFramework, string> = {
  aspnet: 'ASP.NET Core', laravel: 'Laravel', rails: 'Ruby on Rails',
  express: 'Express', fastify: 'Fastify', hono: 'Hono', koa: 'Koa', nestjs: 'NestJS',
  nextjs: 'Next.js', fastapi: 'FastAPI', flask: 'Flask', django: 'Django', spring: 'Spring', go: 'Go',
};

function cleanSource(bytes: number[]): string {
  return [...Buffer.from(bytes).toString('utf8')].filter((character) => {
    const code = character.codePointAt(0)!;
    return code >= 32 && (code < 127 || code > 159);
  }).join('');
}

/** Read a bounded source line only from regular, non-binary files inside the project. */
export async function readSourceLine(root: string, file: string, line: number): Promise<string | undefined> {
  try {
    if (line < 1 || file.split(/[\\/]/).includes('..')) return undefined;
    const realRoot = await fs.realpath(root);
    const realFile = await fs.realpath(path.resolve(realRoot, file));
    const relative = path.relative(realRoot, realFile);
    if (!relative || relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) return undefined;
    const handle = await fs.open(realFile, 'r');
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > 1024 * 1024) return undefined;
      const buffer = Buffer.alloc(4096);
      let offset = 0;
      let current = 1;
      const result: number[] = [];
      while (offset < stat.size) {
        const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, stat.size - offset), offset);
        if (!bytesRead) break;
        const part = buffer.subarray(0, bytesRead);
        if (part.includes(0)) return undefined;
        for (const byte of part) {
          if (byte === 10) current++;
          else if (current === line && result.length < 512) result.push(byte);
        }
        offset += bytesRead;
      }
      return current >= line ? cleanSource(result) : undefined;
    } finally { await handle.close(); }
  } catch { return undefined; }
}

/**
 * Loads project summary asynchronously for the TUI home screen.
 * Read-only: executes zero user code and makes zero network requests.
 */
export async function loadProjectSummary(projectPath: string = '.', spec?: string, adapter?: ProjectFramework): Promise<ProjectSummary> {
  const resolvedPath = path.resolve(projectPath);

  // 1. Project name from package.json if present
  let projectName = path.basename(resolvedPath);
  try {
    const rawPkg = await fs.readFile(path.join(resolvedPath, 'package.json'), 'utf8');
    const parsedPkg = JSON.parse(rawPkg) as { name?: string };
    if (parsedPkg.name) {
      projectName = parsedPkg.name;
    }
  } catch {
    // Ignore missing or malformed package.json
  }

  // 2. Try loading mantis config
  let baseUrl: string | undefined;
  let runnerConfig = null;
  let configError: string | undefined;
  const configCandidate = path.join(resolvedPath, 'mantis.config.json');
  try {
    const cfg = await loadConfig(configCandidate);
    baseUrl = cfg.baseUrl;
    runnerConfig = cfg;
  } catch (err: unknown) {
    const msg = (err as Error).message || '';
    if (!msg.includes('does not exist')) {
      configError = msg;
    }
  }

  // 3. Scan the codebase
  const scanStart = Date.now();
  let model: ApiModel | undefined;
  let scanError: string | undefined;
  let frameworkName = 'Express';
  let frameworkLanguage = 'JavaScript';

  try {
    const detection = adapter ? { status: 'selected' as const, framework: adapter }
      : spec ? { status: 'not-found' as const } : await detectProjectFramework(resolvedPath);
    if (detection.status === 'selected') {
      frameworkName = FRAMEWORK_LABELS[detection.framework];
      frameworkLanguage = detection.framework === 'fastapi' || detection.framework === 'flask' || detection.framework === 'django' ? 'Python'
        : detection.framework === 'spring' ? 'Java'
        : detection.framework === 'go' ? 'Go'
        : detection.framework === 'nestjs' || detection.framework === 'nextjs' ? 'TypeScript'
        : 'JavaScript';
    }
    if (spec) {
      frameworkName = 'OpenAPI';
      frameworkLanguage = 'Specification';
      model = await loadSpecModel(spec);
    } else model = await (await loadProjectAdapter(resolvedPath, adapter)).scan(resolvedPath);
  } catch (err: unknown) {
    scanError = (err as Error).message || 'Failed to scan project';
  }

  const scanMs = Math.max(1, Date.now() - scanStart);

  if (!model) {
    return {
      projectName,
      stack: `${frameworkName} · ${frameworkLanguage}`,
      folder: resolvedPath,
      routesCount: 0,
      confirmedCount: 0,
      uncertainCount: 0,
      readCount: 0,
      writeCount: 0,
      destructiveCount: 0,
      authFoundCount: 0,
      authMissingCount: 0,
      filesCount: 0,
      scanMs,
      baseUrl,
      diagnosticsCount: 0,
      scanError,
      configError,
    };
  }

  const modelFramework = model.project?.framework as ProjectFramework | undefined;
  const modelLanguage = model.project?.language;
  const lang = modelLanguage === 'typescript' ? 'TypeScript' : modelLanguage === 'python' ? 'Python' : modelLanguage === 'java' ? 'Java' : modelLanguage === 'go' ? 'Go' : 'JavaScript';
  const stack = `${modelFramework && modelFramework in FRAMEWORK_LABELS ? FRAMEWORK_LABELS[modelFramework] : frameworkName} · ${lang}`;

  const routesCount = model.endpoints.length;
  const confirmedCount = model.endpoints.filter((e) => e.confidence === 'confirmed').length;
  const uncertainCount = model.endpoints.filter((e) => e.confidence === 'uncertain').length;

  const readCount = model.endpoints.filter((e) => e.effect === 'read').length;
  const writeCount = model.endpoints.filter((e) => e.effect === 'write').length;
  const destructiveCount = model.endpoints.filter((e) => e.effect === 'destructive').length;

  // Audit auth chains
  let authFoundCount = 0;
  let authMissingCount = 0;
  try {
    const auditReport = analyzeAuthAudit(model, runnerConfig);
    authFoundCount = auditReport.summary.withAuthEvidence;
    authMissingCount = auditReport.summary.reviewFirst;
  } catch {
    // Fallback if audit fails
    authFoundCount = model.endpoints.filter(
      (e) => e.auth && e.auth.type !== 'none' && e.auth.type !== 'unknown'
    ).length;
    authMissingCount = model.endpoints.filter(
      (e) =>
        (e.effect === 'write' || e.effect === 'destructive') &&
        (!e.auth || e.auth.type === 'none' || e.auth.type === 'unknown')
    ).length;
  }

  const uniqueFiles = new Set(
    model.endpoints
      .map((e) => e.provenance.filePath)
      .concat(model.diagnostics.map((d) => d.file ?? ''))
      .filter(Boolean)
  );
  const filesCount = uniqueFiles.size;

  // 4. Look up latest session
  let lastSession: ProjectSummary['lastSession'];
  try {
    const sessionsDir = path.join(resolvedPath, '.mantis', 'sessions');
    const latestFile = await findLatestSession(sessionsDir);
    if (latestFile) {
      const session = await loadSession(latestFile);
      const rawFindings: Finding[] = [];
      for (const exec of session.requests) {
        const fakeTestCase: TestCase = {
          id: `${exec.endpointId}::replay`,
          endpointId: exec.endpointId,
          generatorId: 'session-replay',
          description: `Replay of ${exec.endpointId}`,
          expectedBehavior: 'should-accept',
          request: exec.request,
        };

        const fakeEndpoint: Endpoint = {
          id: exec.endpointId,
          method: exec.request.method,
          path: new URL(exec.request.url).pathname,
          effect: exec.request.effect,
          confidence: 'confirmed',
          auth: { type: 'unknown' },
          params: [],
          responses: [],
          middleware: [],
          provenance: { kind: 'literal', filePath: 'session.json', line: 1 },
        };

        for (const oracle of BUILTIN_ORACLES) {
          const result = oracle.judge(fakeTestCase, exec, fakeEndpoint);
          rawFindings.push(...result);
        }
      }

      // Determine max severity
      let maxSeverity = 'info';
      const severityRank: Record<string, number> = { info: 1, low: 2, medium: 3, high: 4 };
      for (const f of rawFindings) {
        if ((severityRank[f.severity] ?? 0) > (severityRank[maxSeverity] ?? 0)) {
          maxSeverity = f.severity;
        }
      }

      const dateStr = session.meta.createdAt ? session.meta.createdAt.slice(0, 10) : 'unknown';
      lastSession = {
        date: dateStr,
        findingsCount: rawFindings.length,
        maxSeverity,
      };
    }
  } catch {
    // If reading session fails, leave lastSession undefined
  }

  return {
    model,
    projectName,
    stack,
    folder: resolvedPath,
    routesCount,
    confirmedCount,
    uncertainCount,
    readCount,
    writeCount,
    destructiveCount,
    authFoundCount,
    authMissingCount,
    filesCount,
    scanMs,
    baseUrl,
    lastSession,
    diagnosticsCount: model.diagnostics.length,
    scanError,
    configError,
  };
}
