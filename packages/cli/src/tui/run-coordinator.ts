import { runTests, type ApiModel, type ExecutionResult, type Finding, type Report, type RunnerConfig, type SkipReason, type TestRunnerEngine } from '@mantis/core';
import { evaluateEndpointSafety, redactExecutionResult, redactSecretValue } from '@mantis/runner';

export type RouteRunResult = {
  status: 'passed' | 'finding' | 'error' | 'skipped';
  message?: string;
  execution?: ExecutionResult;
  executions?: ExecutionResult[];
  skipReason?: SkipReason;
  findings?: Finding[];
  report?: Report;
};

export function summarizeResults(results: Record<string, RouteRunResult>): {
  run: number; passed: number; findings: number; errors: number; skipped: number; skipReasons: Record<string, number>;
} {
  const summary = { run: 0, passed: 0, findings: 0, errors: 0, skipped: 0, skipReasons: {} as Record<string, number> };
  for (const result of Object.values(results)) {
    if (result.status === 'skipped') {
      summary.skipped++;
      const reason = result.message ?? 'unknown';
      summary.skipReasons[reason] = (summary.skipReasons[reason] ?? 0) + 1;
    } else {
      summary.run++;
      if (result.status === 'passed') summary.passed++;
      else if (result.status === 'finding') summary.findings++;
      else summary.errors++;
    }
  }
  return summary;
}

export async function runRoutes(
  routeIds: string[],
  options: {
    runOne: (routeId: string) => Promise<RouteRunResult>;
    progress: (routeId: string, result: RouteRunResult) => void;
    signal: AbortSignal;
  },
): Promise<void> {
  for (const routeId of routeIds) {
    if (options.signal.aborted) break;
    let result: RouteRunResult | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort = () => {};
    const cancelBound = new Promise<undefined>((resolve) => {
      onAbort = () => { timer = setTimeout(() => resolve(undefined), 1500); };
      options.signal.addEventListener('abort', onAbort, { once: true });
      if (options.signal.aborted) onAbort();
    });
    try {
      result = await Promise.race([options.runOne(routeId), cancelBound]);
    } catch (error) {
      result = { status: 'error', message: error instanceof Error ? error.message : String(error) };
    } finally {
      options.signal.removeEventListener('abort', onAbort);
      if (timer) clearTimeout(timer);
    }
    if (!result) break;
    options.progress(routeId, result);
  }
}

/** Run routes independently against the already-scanned model using the normal test engine. */
export async function runModelRoutes(
  model: ApiModel,
  config: RunnerConfig,
  routeIds: string[],
  options: { runner: TestRunnerEngine; signal: AbortSignal; progress: (routeId: string, result: RouteRunResult) => void },
): Promise<void> {
  const endpoints = new Map(model.endpoints.map((endpoint) => [endpoint.id, endpoint]));
  const safeConfig = { ...config, allowedEffects: ['read'] as RunnerConfig['allowedEffects'], allowRemote: false, probePaths: [], limits: { ...config.limits, retries: 0 } };
  let sent = 0;
  await runRoutes(routeIds, {
    signal: options.signal,
    progress: (id, result) => options.progress(id, result.message && safeConfig.auth?.value
      ? { ...result, message: redactSecretValue(result.message, safeConfig.auth.value) } : result),
    runOne: async (routeId) => {
      const endpoint = endpoints.get(routeId);
      if (!endpoint) return { status: 'error', message: 'Route is no longer available' };
      if (endpoint.effect === 'write' || endpoint.effect === 'destructive') {
        return { status: 'skipped', message: 'write needs --allow-write', skipReason: { code: 'effect-not-allowed', message: 'write needs --allow-write', endpointId: routeId } };
      }
      const safety = evaluateEndpointSafety(endpoint, safeConfig);
      if (!safety.runnable) return { status: 'skipped', message: safety.skipReason?.message ?? 'route is not safe to run', skipReason: safety.skipReason };
      if (sent >= safeConfig.limits.maxRequests) return { status: 'skipped', message: 'request limit reached' };
      let last: ExecutionResult | undefined;
      const executions: ExecutionResult[] = [];
      const runner: TestRunnerEngine = {
        execute: async (request) => {
          if (options.signal.aborted || sent >= safeConfig.limits.maxRequests) {
            return { endpointId: request.endpointId, request, durationMs: 0, error: { kind: 'aborted', message: options.signal.aborted ? 'Request cancelled' : 'Request limit reached' } };
          }
          sent++;
          const raw = await options.runner.execute(request);
          last = redactExecutionResult(raw, safeConfig.auth?.value, safeConfig.auth?.header);
          executions.push(last);
          return last;
        },
      };
      const report = await runTests({ model: { ...model, endpoints: [endpoint] }, config: safeConfig, runner, minConfidence: 'medium' });
      report.results = report.results.map((result) => {
        const redacted = redactExecutionResult({ endpointId: result.endpointId, request: result.request, response: result.response, error: result.error, durationMs: 0 }, safeConfig.auth?.value, safeConfig.auth?.header);
        return { ...result, request: redacted.request, response: redacted.response, error: redacted.error };
      });
      if (safeConfig.auth?.value) {
        const secret = safeConfig.auth.value;
        const serialized = JSON.stringify(report, (_key, value: unknown) => typeof value === 'string' ? redactSecretValue(value, secret) : value);
        Object.assign(report, JSON.parse(serialized) as Report);
      }
      const errors = report.results.find((result) => result.error);
      return {
        status: errors ? 'error' : report.findings.length ? 'finding' : 'passed',
        ...(errors ? { message: errors.error?.message } : {}),
        execution: last,
        executions,
        findings: report.findings,
        report,
      };
    },
  });
}
