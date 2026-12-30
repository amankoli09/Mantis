import type { ApiModel } from '../schema/model.js';
import type { RunnerConfig, RequestPlan, ExecutionError } from '../schema/runner.js';
import {
  filterFindingsByConfidence,
  type Report,
  type TestResult,
  type TestResultStatus,
  type Finding,
  type FindingConfidence,
  type CircuitBreakerMeta,
} from '../schema/test-engine.js';
import type { GeneratorPlugin, OraclePlugin, TestRunnerEngine } from '../plugins/types.js';
import { BUILTIN_GENERATORS } from '../generators/index.js';
import { BUILTIN_ORACLES } from '../oracles/index.js';
import { planTests } from '../planner/index.js';
import { redactBinaryPayloads } from '../helpers/binary-redaction.js';
import { runCrossAnalysis } from '../analysis/cross-analysis.js';

export interface RunTestsOptions {
  model: ApiModel;
  config: RunnerConfig;
  runner: TestRunnerEngine;
  generators?: GeneratorPlugin[];
  oracles?: OraclePlugin[];
  minConfidence?: FindingConfidence;
}

/**
 * Runs a deterministic test cycle:
 * 1. Plans test cases from ApiModel + config.
 * 2. Safely executes non-skipped test cases via injected TestRunnerEngine.
 * 3. Judges outputs using response Oracles.
 * 4. Deduplicates findings deterministically and produces validated Report.
 */
export async function runTests(options: RunTestsOptions): Promise<Report> {
  const startTime = Date.now();
  const generators = options.generators ?? BUILTIN_GENERATORS;
  const oracles = options.oracles ?? BUILTIN_ORACLES;

  const testCases = planTests(options.model, options.config, generators);
  const endpointMap = new Map(options.model.endpoints.map((e) => [e.id, e]));

  const results: TestResult[] = [];
  const rawFindings: Finding[] = [];

  const maxConsecutiveFailures = options.config.limits?.maxConsecutiveFailures ?? 3;
  let consecutiveConnectionErrors = 0;
  let lastResponsiveRequest: RequestPlan | undefined;
  let firstFailingRequest: RequestPlan | undefined;
  let circuitBreakerTripped = false;
  let trippingError: ExecutionError | undefined;

  for (let i = 0; i < testCases.length; i++) {
    const testCase = testCases[i]!;
    const endpoint = endpointMap.get(testCase.endpointId);
    if (!endpoint) {
      continue;
    }

    if (testCase.skip) {
      results.push({
        testId: testCase.id,
        endpointId: testCase.endpointId,
        generatorId: testCase.generatorId,
        status: 'skipped',
        skipReason: testCase.skip,
        request: testCase.request,
      });
      continue;
    }

    if (circuitBreakerTripped) {
      results.push({
        testId: testCase.id,
        endpointId: testCase.endpointId,
        generatorId: testCase.generatorId,
        status: 'not-run',
        request: testCase.request,
        error: {
          kind: trippingError?.kind ?? 'connection-refused',
          message: `Target unreachable: circuit breaker tripped after ${maxConsecutiveFailures} consecutive network failures`,
        },
      });
      continue;
    }

    const executionResult = await options.runner.execute(testCase.request);

    const isConnectionFailure = Boolean(
      executionResult.error &&
        (executionResult.error.kind === 'connection-refused' ||
          executionResult.error.kind === 'connection-reset' ||
          executionResult.error.kind === 'dns'),
    );

    if (executionResult.response) {
      lastResponsiveRequest = testCase.request;
      consecutiveConnectionErrors = 0;
      firstFailingRequest = undefined;
    } else if (isConnectionFailure) {
      if (consecutiveConnectionErrors === 0) {
        firstFailingRequest = testCase.request;
      }
      consecutiveConnectionErrors++;
      trippingError = executionResult.error;
      if (consecutiveConnectionErrors >= maxConsecutiveFailures) {
        circuitBreakerTripped = true;
      }
    } else {
      consecutiveConnectionErrors = 0;
    }

    let status: TestResultStatus = 'passed';
    if (isConnectionFailure) {
      status = 'not-run';
    } else if (executionResult.error && !executionResult.response) {
      status = 'failed';
    } else {
      for (const oracle of oracles) {
        const oracleFindings = oracle.judge(testCase, executionResult, endpoint);
        if (oracleFindings.length > 0) {
          status = 'failed';
          rawFindings.push(...oracleFindings);
        }
      }
    }

    results.push({
      testId: testCase.id,
      endpointId: testCase.endpointId,
      generatorId: testCase.generatorId,
      status,
      request: testCase.request,
      ...(executionResult.response ? { response: executionResult.response } : {}),
      ...(executionResult.error ? { error: executionResult.error } : {}),
    });
  }

  // Cross-analysis: run only if circuit breaker did not trip
  if (!circuitBreakerTripped) {
    const crossFindings = await runCrossAnalysis({
      model: options.model,
      config: options.config,
      runner: options.runner,
      results,
    });
    rawFindings.push(...crossFindings);
  }

  // Deduplicate findings deterministically by (endpointId, ruleId)
  const findingMap = new Map<string, Finding>();
  for (const f of rawFindings) {
    const key = `${f.endpointId}::${f.ruleId}`;
    if (!findingMap.has(key)) {
      findingMap.set(key, f);
    }
  }

  const sortedFindings = Array.from(findingMap.values()).sort((a, b) => {
    if (a.endpointId !== b.endpointId) {
      return a.endpointId < b.endpointId ? -1 : 1;
    }
    return a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0;
  });

  const findings = options.minConfidence
    ? filterFindingsByConfidence(sortedFindings, options.minConfidence)
    : sortedFindings;

  const total = results.length;
  const passed = results.filter((r) => r.status === 'passed').length;
  const failed = results.filter((r) => r.status === 'failed').length;
  const skipped = results.filter((r) => r.status === 'skipped').length;
  const notRun = results.filter((r) => r.status === 'not-run').length;

  const circuitBreaker: CircuitBreakerMeta | undefined = circuitBreakerTripped
    ? {
        tripped: true,
        consecutiveFailures: maxConsecutiveFailures,
        ...(lastResponsiveRequest ? { lastResponsiveRequest } : {}),
        ...(firstFailingRequest ? { firstFailingRequest } : {}),
      }
    : undefined;

  const report: Report = {
    reportVersion: '1.1.0',
    summary: {
      total,
      passed,
      failed,
      skipped,
      notRun,
    },
    findings,
    results,
    meta: {
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - startTime,
      ...(circuitBreaker ? { circuitBreaker } : {}),
    },
  };
  return redactBinaryPayloads(report, testCases.map(test => test.request));
}
