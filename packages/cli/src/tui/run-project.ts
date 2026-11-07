import path from 'node:path';
import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { Report, RunnerConfig, Session } from '@mantis/core';
import { loadConfig, preflightCheck, redactSecretValue, saveSession, validateBaseUrl, validateConfig } from '@mantis/runner';
import { summarizeResults, type RouteRunResult } from './run-coordinator.js';

export async function createRunConfig(root: string, baseUrl: string): Promise<RunnerConfig> {
  const file = path.join(root, 'mantis.config.json');
  let exists = true;
  try { await fs.access(file); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    exists = false;
  }
  const config = exists ? await loadConfig(file) : validateConfig({
    baseUrl, allowedEffects: ['read'], pathParamSamples: { id: '1', userId: '1' },
  });
  return { ...config, baseUrl, allowedEffects: ['read'], allowRemote: false, limits: { ...config.limits, retries: 0 }, probePaths: [] };
}

export async function preflightTarget(
  url: string,
  check: typeof preflightCheck = preflightCheck,
): Promise<{ ok: boolean; error?: string }> {
  try {
    validateBaseUrl(url, false);
    return await check(url, 1500, { allowRemote: false });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function combineReports(results: Record<string, RouteRunResult>, durationMs: number): Report {
  const reports = Object.values(results).flatMap((result) => result.report ? [result.report] : []);
  const summary = summarizeResults(results);
  return {
    reportVersion: '1.1.0',
    results: reports.flatMap((report) => report.results),
    findings: reports.flatMap((report) => report.findings),
    summary: { total: summary.run + summary.skipped, passed: summary.passed, failed: summary.findings + summary.errors, skipped: summary.skipped, notRun: 0 },
    meta: { generatedAt: new Date().toISOString(), durationMs },
  };
}

export async function saveRunSession(root: string, config: RunnerConfig, results: Record<string, RouteRunResult>, durationMs: number): Promise<string> {
  const session: Session = {
    meta: { sessionId: randomUUID(), createdAt: new Date().toISOString(), durationMs, targetBaseUrl: redactSecretValue(config.baseUrl, config.auth?.value), toolVersion: '0.1.0' },
    config,
    requests: Object.values(results).flatMap((result) => result.executions ?? []),
    skips: Object.values(results).flatMap((result) => result.skipReason ? [result.skipReason] : []),
  };
  return saveSession(session, path.join(root, '.mantis', 'sessions'));
}
