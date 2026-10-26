import type { TestRunnerEngine } from '../plugins/types.js';
import type { RunnerConfig, RequestPlan, ExecutionResult } from '../schema/runner.js';
import type { Finding } from '../schema/test-engine.js';
import type { StatefulFlow, FlowRunResult, FlowStepExecution } from './types.js';

export const FLOW_STILL_READABLE_RULE = {
  ruleId: 'flow-resource-still-readable-after-delete',
  category: 'Robustness',
  defaultSeverity: 'error',
  defaultConfidence: 'high',
  description: 'Resource remained readable with HTTP 200 after a successful deletion request.',
} as const;

export const FLOW_STEP_FAILED_RULE = {
  ruleId: 'flow-step-failed',
  category: 'Reliability',
  defaultSeverity: 'warning',
  defaultConfidence: 'medium',
  description: 'Stateful lifecycle flow failed at an expected step.',
} as const;

function extractResourceId(result: ExecutionResult): string | undefined {
  // 1. Try parsing body JSON for id or _id
  if (result.response?.body) {
    try {
      const data = JSON.parse(result.response.body);
      if (data && typeof data === 'object') {
        if (data.id !== undefined && data.id !== null) return String(data.id);
        if (data._id !== undefined && data._id !== null) return String(data._id);
        if (data.data?.id !== undefined) return String(data.data.id);
      }
    } catch {
      // not JSON
    }
  }

  // 2. Try Location header
  const location = result.response?.headers?.location;
  if (location) {
    const parts = location.split('/');
    const last = parts.pop() || parts.pop();
    if (last) return last;
  }

  return undefined;
}

export async function runStatefulFlow(
  flow: StatefulFlow,
  config: RunnerConfig & { disposableEnvironment?: boolean },
  runner: TestRunnerEngine,
): Promise<FlowRunResult> {
  // Safety Guard: Require disposable declaration
  if (!config.disposableEnvironment) {
    throw new Error(
      `Stateful flow "${flow.id}" refused: stateful flows send mutations and require explicit disposableEnvironment declaration. Set "disposableEnvironment: true" to permit.`,
    );
  }

  const executions: FlowStepExecution[] = [];
  const findings: Finding[] = [];
  let createdResourceId: string | undefined = undefined;
  let isDeleted = false;
  const leftovers: string[] = [];

  try {
    for (const step of flow.steps) {
      // Build URL substituting the dynamic id param if available
      let path = step.endpoint.path;
      if (createdResourceId && path.includes(`:${flow.idParamName}`)) {
        path = path.replace(`:${flow.idParamName}`, encodeURIComponent(createdResourceId));
      } else if (createdResourceId && path.includes('/:')) {
        path = path.replace(/\/:[^/]+/, `/${encodeURIComponent(createdResourceId)}`);
      }

      const fullUrl = new URL(path, config.baseUrl).toString();
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        accept: 'application/json, */*',
      };
      if (config.auth?.value) {
        headers[config.auth.header ?? 'Authorization'] = config.auth.value;
      }

      const plan: RequestPlan = {
        endpointId: step.endpoint.id,
        method: step.endpoint.method,
        url: fullUrl,
        headers,
        effect: step.endpoint.effect,
        body: step.kind === 'create' || step.kind === 'update' ? JSON.stringify({ name: 'mantis_test_item' }) : undefined,
      };

      const result = await runner.execute(plan);
      const status = result.response?.status ?? 0;
      const stepSuccess = step.expectedStatus.includes(status);

      executions.push({
        step,
        status,
        durationMs: result.durationMs,
        success: stepSuccess,
        error: result.error?.message,
      });

      if (step.kind === 'create') {
        createdResourceId = extractResourceId(result) || '1';
      } else if (step.kind === 'delete' && stepSuccess) {
        isDeleted = true;
      } else if (step.kind === 'verify-deleted') {
        // If verify-deleted returned 200, this is a planted/real bug: resource still readable after delete!
        if (status >= 200 && status < 300) {
          findings.push({
            ruleId: FLOW_STILL_READABLE_RULE.ruleId,
            severity: FLOW_STILL_READABLE_RULE.defaultSeverity,
            endpointId: step.endpoint.id,
            message: `Resource "${createdResourceId}" still returned HTTP ${status} after deletion`,
            evidence: {
              request: {
                method: step.endpoint.method,
                path: fullUrl,
                headers,
              },
              response: {
                status,
                headers: result.response?.headers,
                bodySnippet: result.response?.body?.slice(0, 500),
              },
            },
            source: {
              file: step.endpoint.provenance.filePath,
              line: step.endpoint.provenance.line,
            },
            confidence: 'high',
            confidenceReason: 'Verified sequential flow: resource was deleted but subsequent GET still succeeded',
          });
        }
      }

      // If a non-verify step failed, break flow
      if (!stepSuccess && step.kind !== 'verify-deleted') {
        break;
      }
    }
  } finally {
    // Guaranteed Cleanup: Delete created resource if not already deleted
    if (createdResourceId && !isDeleted && flow.deleteEndpoint) {
      try {
        let cleanupPath = flow.deleteEndpoint.path;
        if (cleanupPath.includes(`:${flow.idParamName}`)) {
          cleanupPath = cleanupPath.replace(`:${flow.idParamName}`, encodeURIComponent(createdResourceId));
        } else {
          cleanupPath = cleanupPath.replace(/\/:[^/]+/, `/${encodeURIComponent(createdResourceId)}`);
        }
        const cleanupUrl = new URL(cleanupPath, config.baseUrl).toString();
        const cleanupPlan: RequestPlan = {
          endpointId: flow.deleteEndpoint.id,
          method: 'DELETE',
          url: cleanupUrl,
          headers: { accept: '*/*' },
          effect: 'destructive',
        };
        const cleanupRes = await runner.execute(cleanupPlan);
        const cleanupStatus = cleanupRes.response?.status ?? 0;
        if (cleanupStatus >= 200 && cleanupStatus < 300) {
          isDeleted = true;
        } else {
          leftovers.push(createdResourceId);
        }
      } catch {
        leftovers.push(createdResourceId);
      }
    }
  }

  const allRequiredStepsPassed = executions.every((e) =>
    e.step.kind === 'verify-deleted' ? e.step.expectedStatus.includes(e.status) : e.success,
  );

  return {
    flowId: flow.id,
    resourceName: flow.resourceName,
    success: allRequiredStepsPassed && findings.length === 0,
    createdResourceId,
    cleanedUp: isDeleted || createdResourceId === undefined,
    leftovers,
    executions,
    findings,
  };
}
