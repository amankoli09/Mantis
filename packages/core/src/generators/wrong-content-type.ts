import type { Endpoint } from '../schema/endpoint.js';
import type { RunnerConfig } from '../schema/runner.js';
import type { TestCase } from '../schema/test-engine.js';
import type { GeneratorPlugin } from '../plugins/types.js';
import { resolveEndpointUrl } from '../helpers/planner-helpers.js';
import { getBodyParams } from '../helpers/body-helpers.js';

export const wrongContentTypeGenerator: GeneratorPlugin = {
  id: 'wrong-content-type',
  name: 'Wrong Content-Type Generator',
  generate(endpoint: Endpoint, config: RunnerConfig): TestCase[] {
    const bodyParams = getBodyParams(endpoint);
    const isBodyMethod = ['POST', 'PUT', 'PATCH'].includes(endpoint.method);

    if (!isBodyMethod && bodyParams.length === 0) {
      return [];
    }

    const { url, skip } = resolveEndpointUrl(endpoint, config);

    const headers: Record<string, string> = {
      'content-type': 'text/plain',
      accept: 'application/json, */*',
    };

    if (config.auth?.value) {
      const headerName = config.auth.header ?? 'Authorization';
      headers[headerName] = config.auth.value;
    }

    return [
      {
        id: `${endpoint.id}::wrong-content-type`,
        endpointId: endpoint.id,
        generatorId: 'wrong-content-type',
        description: `Wrong Content-Type (text/plain) should yield 400 or 415, not 500 on ${endpoint.id}`,
        expectedBehavior: 'should-reject',
        request: {
          endpointId: endpoint.id,
          method: endpoint.method,
          url,
          headers,
          body: '{"message": "wrong content type payload"}',
          effect: endpoint.effect,
        },
        ...(skip ? { skip } : {}),
      },
    ];
  },
};
