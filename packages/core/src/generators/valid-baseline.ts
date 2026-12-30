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
  getSampleValueFromSchema,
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
        search.set(q.name, String(getSampleValueForParam(q, config)));
      }
      finalUrl += `?${search.toString()}`;
    }

    const headers: Record<string, string> = {
      accept: 'application/json, */*',
    };
    for (const param of endpoint.params.filter(p => p.in === 'header')) {
      headers[param.name] = String(getSampleValueForParam(param, config));
    }
    const cookies = endpoint.params.filter(p => p.in === 'cookie')
      .map(p => `${encodeURIComponent(p.name)}=${encodeURIComponent(String(getSampleValueForParam(p, config)))}`);
    if (cookies.length) headers.cookie = cookies.join('; ');

    if (config.auth?.value) {
      const headerName = config.auth.header ?? 'Authorization';
      headers[headerName] = config.auth.value;
    }

    let body: string | undefined;
    let baselineConfidence: 'high' | 'low' = 'high';

    if (['POST', 'PUT', 'PATCH'].includes(endpoint.method) || bodyParams.length > 0) {
      headers['content-type'] = endpoint.requestBody?.contentType ?? 'application/json';
      for (const b of bodyParams) {
        if (b.type === 'unknown' && override?.[b.name] === undefined) {
          baselineConfidence = 'low';
        }
      }
      const schema = endpoint.requestBody?.schema;
      const rootValue = schema && typeof schema.type === 'string' && schema.type !== 'object' && !schema.properties
        ? getSampleValueFromSchema(schema, 'body', schema.type)
        : buildBaselineBody(endpoint, config);
      body = JSON.stringify(rootValue);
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
