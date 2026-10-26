import type { Endpoint, HttpMethod } from '../schema/endpoint.js';
import type { RunnerConfig } from '../schema/runner.js';
import type { TestCase } from '../schema/test-engine.js';
import type { GeneratorPlugin } from '../plugins/types.js';
import { resolveEndpointUrl } from '../helpers/planner-helpers.js';

export const unsupportedMethodGenerator: GeneratorPlugin = {
  id: 'unsupported-method',
  name: 'Unsupported HTTP Method Generator',
  generate(endpoint: Endpoint, config: RunnerConfig): TestCase[] {
    let probeMethod: HttpMethod;
    if (endpoint.method === 'GET') {
      probeMethod = 'PATCH';
    } else if (endpoint.method === 'POST') {
      probeMethod = 'PATCH';
    } else {
      probeMethod = 'OPTIONS';
    }

    const { url, skip } = resolveEndpointUrl(endpoint, config);

    const headers: Record<string, string> = {
      accept: 'application/json, */*',
    };

    if (config.auth?.value) {
      const headerName = config.auth.header ?? 'Authorization';
      headers[headerName] = config.auth.value;
    }

    return [
      {
        id: `${endpoint.id}::unsupported-method`,
        endpointId: endpoint.id,
        generatorId: 'unsupported-method',
        description: `Unsupported HTTP method ${probeMethod} on ${endpoint.id} should yield 405 or 404`,
        expectedBehavior: 'should-reject',
        request: {
          endpointId: endpoint.id,
          method: probeMethod,
          url,
          headers,
          effect: 'read',
        },
        ...(skip ? { skip } : {}),
      },
    ];
  },
};
