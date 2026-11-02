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
import { scanProject } from '@mantis/adapter-express';
import { loadConfig, loadSession, findLatestSession } from '@mantis/runner';
import type { ProjectSummary } from './state.js';

/**
 * Loads project summary asynchronously for the TUI home screen.
 * Read-only: executes zero user code and makes zero network requests.
 */
export async function loadProjectSummary(projectPath: string = '.'): Promise<ProjectSummary> {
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

  try {
    model = await scanProject(resolvedPath);
  } catch (err: unknown) {
    scanError = (err as Error).message || 'Failed to scan project';
  }

  const scanMs = Math.max(1, Date.now() - scanStart);

  if (!model) {
    return {
      projectName,
      stack: 'Express · JavaScript',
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

  const lang = model.project?.language === 'typescript' ? 'TypeScript' : 'JavaScript';
  const stack = `Express · ${lang}`;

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
  const filesCount = Math.max(1, uniqueFiles.size);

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
