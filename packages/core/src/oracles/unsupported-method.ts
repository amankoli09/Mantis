import type { Endpoint } from '../schema/endpoint.js';
import type { ExecutionResult } from '../schema/runner.js';
import type { TestCase, Finding } from '../schema/test-engine.js';
import type { OraclePlugin } from '../plugins/types.js';

export const UNSUPPORTED_METHOD_RULE = {
  ruleId: 'unsupported-method-handled',
  category: 'Robustness',
  defaultSeverity: 'warning',
  defaultConfidence: 'high',
  description:
    'Unsupported HTTP method returned unexpected 2xx success or 5xx crash instead of 405 Method Not Allowed or 404.',
} as const;

export const unsupportedMethodOracle: OraclePlugin = {
  id: 'unsupported-method-oracle',
  name: 'Unsupported Method Oracle',
  rules: [UNSUPPORTED_METHOD_RULE],
  judge(testCase: TestCase, result: ExecutionResult, endpoint: Endpoint): Finding[] {
    if (testCase.generatorId !== 'unsupported-method') {
      return [];
    }

    const status = result.response?.status;
    if (status === undefined) {
      return [];
    }

    // Expected responses are 405 (Method Not Allowed), 404 (Not Found), 501 (Not Implemented)
    if (status === 405 || status === 404 || status === 501) {
      return [];
    }

    const isSuccess = status >= 200 && status < 300;
    const isServerError = status >= 500;

    if (isSuccess || isServerError) {
      return [
        {
          ruleId: UNSUPPORTED_METHOD_RULE.ruleId,
          severity: isServerError ? 'error' : 'warning',
          endpointId: endpoint.id,
          message: isSuccess
            ? `Unsupported HTTP method ${testCase.request.method} unexpectedly returned ${status} success`
            : `Unsupported HTTP method ${testCase.request.method} caused HTTP ${status} server error`,
          evidence: {
            request: {
              method: testCase.request.method,
              path: testCase.request.url,
              headers: testCase.request.headers,
            },
            response: {
              status,
              headers: result.response?.headers,
              bodySnippet: result.response?.body?.slice(0, 500),
            },
          },
          source: {
            file: endpoint.provenance.filePath,
            line: endpoint.provenance.line,
          },
          confidence: 'high',
          confidenceReason: isSuccess
            ? 'Endpoint accepted an unsupported HTTP method without validation'
            : `Endpoint crashed with HTTP ${status} when receiving unsupported HTTP method`,
        },
      ];
    }

    return [];
  },
};
