import type { Endpoint } from '../schema/endpoint.js';
import type { RunnerConfig } from '../schema/runner.js';
import type { TestCase } from '../schema/test-engine.js';
import type { GeneratorPlugin } from '../plugins/types.js';
import { resolveEndpointUrl } from '../helpers/planner-helpers.js';
import { getBodyParams } from '../helpers/body-helpers.js';

export const malformedJsonGenerator: GeneratorPlugin = {
  id: 'malformed-json',
  name: 'Malformed JSON Body Generator',
  generate(endpoint: Endpoint, config: RunnerConfig): TestCase[] {
    const bodyParams = getBodyParams(endpoint);
    const isBodyMethod = ['POST', 'PUT', 'PATCH'].includes(endpoint.method);

    if (!isBodyMethod && bodyParams.length === 0) {
      return [];
    }

    const { url, skip } = resolveEndpointUrl(endpoint, config);

    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json, */*',
    };

    if (config.auth?.value) {
      const headerName = config.auth.header ?? 'Authorization';
      headers[headerName] = config.auth.value;
    }

    return [
      {
        id: `${endpoint.id}::malformed-json`,
        endpointId: endpoint.id,
        generatorId: 'malformed-json',
        description: `Malformed JSON payload should yield 4xx client error, not 5xx or crash on ${endpoint.id}`,
        expectedBehavior: 'should-reject',
        request: {
          endpointId: endpoint.id,
          method: endpoint.method,
          url,
          headers,
          body: '{"invalid_json: truncated',
          effect: endpoint.effect,
        },
        ...(skip ? { skip } : {}),
      },
    ];
  },
};
