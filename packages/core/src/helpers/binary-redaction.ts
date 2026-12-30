import type { RequestPlan } from '../schema/runner.js';

export function redactBinaryRequest(request: RequestPlan): RequestPlan {
  if (request.bodyEncoding !== 'base64') return request;
  const copy = { ...request, body: '[binary payload omitted]' };
  delete copy.bodyEncoding;
  return copy;
}

/** Remove encoded request bodies from reports and finding evidence. */
export function redactBinaryPayloads<T>(value: T, requests: RequestPlan[]): T {
  const bodies = new Set(requests.filter(r => r.bodyEncoding === 'base64' && r.body).map(r => r.body!));
  function visit(item: unknown): unknown {
    if (typeof item === 'string') return bodies.has(item) ? '[binary payload omitted]' : item;
    if (Array.isArray(item)) return item.map(visit);
    if (!item || typeof item !== 'object') return item;
    return Object.fromEntries(Object.entries(item).filter(([key, val]) => !(key === 'bodyEncoding' && val === 'base64'))
      .map(([key, val]) => [key, visit(val)]));
  }
  return bodies.size ? visit(value) as T : value;
}
