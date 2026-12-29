import type { Endpoint } from '../schema/endpoint.js';
import type { RunnerConfig } from '../schema/runner.js';
import type { TestCase } from '../schema/test-engine.js';
import type { GeneratorPlugin } from '../plugins/types.js';
import { resolveEndpointUrl } from '../helpers/planner-helpers.js';
import {
  buildBaselineBody,
  getBodyOverride,
  getBodyParams,
  getSampleValueForParam,
} from '../helpers/body-helpers.js';

export const validBaselineGenerator: GeneratorPlugin = {
  id: 'valid-baseline',
  name: 'Valid Baseline Input Generator',
  generate(endpoint: Endpoint, config: RunnerConfig): TestCase[] {
    const { url, skip } = resolveEndpointUrl(endpoint, config);

    const queryParams = endpoint.params.filter((p) => p.in === 'query');
    const bodyParams = getBodyParams(endpoint);
    const override = getBodyOverride(endpoint, config);

    let finalUrl = url;
    if (queryParams.length > 0) {
      const search = new URLSearchParams();
      for (const q of queryParams) {
        search.set(q.name, String(getSampleValueForParam(q)));
      }
      finalUrl += `?${search.toString()}`;
    }

    const headers: Record<string, string> = {
      accept: 'application/json, */*',
    };

    if (config.auth?.value) {
      const headerName = config.auth.header ?? 'Authorization';
      headers[headerName] = config.auth.value;
    }

    let body: string | undefined;
    let baselineConfidence: 'high' | 'low' = 'high';

    if (['POST', 'PUT', 'PATCH'].includes(endpoint.method) || bodyParams.length > 0) {
      headers['content-type'] = 'application/json';
      for (const b of bodyParams) {
        if (b.type === 'unknown' && override?.[b.name] === undefined) {
          baselineConfidence = 'low';
        }
      }
      body = JSON.stringify(buildBaselineBody(endpoint, config));
    }

    const testCase: TestCase = {
      id: `${endpoint.id}::valid-baseline`,
      endpointId: endpoint.id,
      generatorId: 'valid-baseline',
      description: `Baseline request with valid inputs for ${endpoint.id}`,
      expectedBehavior: 'should-accept',
      baselineConfidence,
      request: {
        endpointId: endpoint.id,
        method: endpoint.method,
        url: finalUrl,
        headers,
        effect: endpoint.effect,
        ...(body !== undefined ? { body } : {}),
      },
      ...(skip ? { skip } : {}),
    };

    return [testCase];
  },
};
