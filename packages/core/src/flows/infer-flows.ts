import type { ApiModel } from '../schema/model.js';
import type { Endpoint } from '../schema/endpoint.js';
import type { StatefulFlow, FlowStep } from './types.js';

function normalizeResourcePrefix(path: string): string {
  // Strip trailing slash
  const cleaned = path.replace(/\/+$/, '');
  // If it ends with parameter like /:id, strip the parameter
  return cleaned.replace(/\/:[^/]+$/, '');
}

function findPathIdParam(endpoint: Endpoint): string | undefined {
  const pathParam = endpoint.params.find(
    (p) => p.in === 'path' && (p.name === 'id' || p.name.toLowerCase().endsWith('id')),
  );
  if (pathParam) return pathParam.name;
  const anyPathParam = endpoint.params.find((p) => p.in === 'path');
  return anyPathParam?.name;
}

/**
 * Infers stateful lifecycle flows (create -> read -> update -> delete -> verify deleted)
 * by grouping endpoints by their base resource path prefix.
 */
export function inferStatefulFlows(model: ApiModel): StatefulFlow[] {
  const resourceGroups = new Map<
    string,
    {
      creates: Endpoint[];
      reads: Endpoint[];
      updates: Endpoint[];
      deletes: Endpoint[];
    }
  >();

  for (const ep of model.endpoints) {
    const prefix = normalizeResourcePrefix(ep.path);
    if (!prefix || prefix === '') continue;

    if (!resourceGroups.has(prefix)) {
      resourceGroups.set(prefix, { creates: [], reads: [], updates: [], deletes: [] });
    }
    const group = resourceGroups.get(prefix)!;

    if (ep.method === 'POST') {
      group.creates.push(ep);
    } else if (ep.method === 'GET' && ep.path.includes('/:')) {
      group.reads.push(ep);
    } else if ((ep.method === 'PUT' || ep.method === 'PATCH') && ep.path.includes('/:')) {
      group.updates.push(ep);
    } else if (ep.method === 'DELETE' && ep.path.includes('/:')) {
      group.deletes.push(ep);
    }
  }

  const flows: StatefulFlow[] = [];

  for (const [prefix, group] of resourceGroups.entries()) {
    if (group.creates.length === 0 || group.reads.length === 0) {
      continue;
    }

    const createEndpoint = group.creates[0]!;
    const readEndpoint = group.reads[0]!;
    const updateEndpoint = group.updates[0];
    const deleteEndpoint = group.deletes[0];

    const idParam = findPathIdParam(readEndpoint) ?? 'id';
    const resourceName = prefix.split('/').filter(Boolean).pop() ?? 'resource';

    const steps: FlowStep[] = [
      {
        kind: 'create',
        endpoint: createEndpoint,
        expectedStatus: [200, 201, 202],
        description: `Create ${resourceName} via ${createEndpoint.id}`,
      },
      {
        kind: 'read',
        endpoint: readEndpoint,
        expectedStatus: [200],
        description: `Read created ${resourceName} via ${readEndpoint.id}`,
      },
    ];

    if (updateEndpoint) {
      steps.push({
        kind: 'update',
        endpoint: updateEndpoint,
        expectedStatus: [200, 204],
        description: `Update ${resourceName} via ${updateEndpoint.id}`,
      });
    }

    if (deleteEndpoint) {
      steps.push({
        kind: 'delete',
        endpoint: deleteEndpoint,
        expectedStatus: [200, 202, 204],
        description: `Delete ${resourceName} via ${deleteEndpoint.id}`,
      },
      {
        kind: 'verify-deleted',
        endpoint: readEndpoint,
        expectedStatus: [404, 410],
        description: `Verify deleted ${resourceName} returns 404/410 via ${readEndpoint.id}`,
      });
    }

    flows.push({
      id: `flow::${resourceName}::lifecycle`,
      resourceName,
      createEndpoint,
      readEndpoint,
      updateEndpoint,
      deleteEndpoint,
      idParamName: idParam,
      steps,
    });
  }

  return flows.sort((a, b) => a.id.localeCompare(b.id));
}
