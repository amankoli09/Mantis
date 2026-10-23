import type { ApiModel } from '../schema/model.js';
import type { Endpoint } from '../schema/endpoint.js';
import { getEndpointPrefix, type HttpExportOptions } from './types.js';

/**
 * Formats a single endpoint into an RFC 7230 / REST Client .http block.
 */
function formatHttpEndpoint(endpoint: Endpoint): string {
  const isUncertain = endpoint.confidence === 'uncertain';
  const lines: string[] = [];

  const titlePrefix = isUncertain ? '[UNCERTAIN] ' : '';
  lines.push(`### ${titlePrefix}${endpoint.method} ${endpoint.path}`);

  // Provenance & Metadata comments
  if (isUncertain) {
    const reasonPart = endpoint.confidenceReason ? ` (Reason: ${endpoint.confidenceReason})` : '';
    lines.push(`# WARNING: Uncertain endpoint${reasonPart}`);
  }

  if (endpoint.provenance) {
    const colPart = typeof endpoint.provenance.column === 'number' ? `:${endpoint.provenance.column}` : '';
    lines.push(`# Source: ${endpoint.provenance.filePath}:${endpoint.provenance.line}${colPart}`);
  }

  lines.push(`# Effect: ${endpoint.effect} | Confidence: ${endpoint.confidence}`);

  // Path params hint
  const pathParams = endpoint.params.filter((p) => p.in === 'path');
  for (const pp of pathParams) {
    const desc = pp.description ? ` - ${pp.description}` : '';
    lines.push(`# Path param: ${pp.name} (${pp.type ?? 'string'})${desc}`);
  }

  const bodyParams = endpoint.params.filter((p) => p.in === 'body');
  const hasJsonBody = endpoint.requestBody?.schema || bodyParams.length > 0;

  if (isUncertain) {
    lines.push('# Disabled by default due to dynamic runtime path expression:');
    lines.push(`# ${endpoint.method} {{baseUrl}}${endpoint.path}`);
    lines.push('# Accept: application/json');
    lines.push('# Authorization: Bearer {{authToken}}');
  } else {
    lines.push(`${endpoint.method} {{baseUrl}}${endpoint.path}`);
    if (hasJsonBody) {
      lines.push('Content-Type: application/json');
    }
    lines.push('Accept: application/json');
    lines.push('# Authorization: Bearer {{authToken}}');

    if (hasJsonBody) {
      lines.push('');
      if (bodyParams.length > 0) {
        const sortedBody = [...bodyParams].sort((a, b) => a.name.localeCompare(b.name));
        lines.push('{\n' + sortedBody.map((b) => `  "${b.name}": ""`).join(',\n') + '\n}');
      } else {
        lines.push('{}');
      }
    }
  }

  return lines.join('\n');
}

/**
 * Exports an ApiModel into a VS Code REST Client and JetBrains HTTP Client compatible .http file string.
 */
export function exportHttp(
  model: ApiModel,
  options: HttpExportOptions = {}
): string {
  const baseUrl = options.baseUrl ?? 'http://localhost:3000';
  const authToken = options.authTokenPlaceholder ?? 'your-auth-token-here';
  const projectName = options.title ?? model.project?.name ?? 'Mantis Exported API';

  // Deterministically sort endpoints
  const sortedEndpoints = [...model.endpoints].sort((a, b) => {
    const pathCmp = a.path.localeCompare(b.path);
    if (pathCmp !== 0) return pathCmp;
    return a.method.localeCompare(b.method);
  });

  const uncertainEndpoints = sortedEndpoints.filter((e) => e.confidence === 'uncertain');
  const confirmedCount = sortedEndpoints.length - uncertainEndpoints.length;

  // Group endpoints by mount prefix
  const groups = new Map<string, Endpoint[]>();
  for (const ep of sortedEndpoints) {
    const prefix = getEndpointPrefix(ep);
    if (!groups.has(prefix)) {
      groups.set(prefix, []);
    }
    groups.get(prefix)!.push(ep);
  }

  const lines: string[] = [];

  // 1. Variables at the top
  lines.push(`@baseUrl = ${baseUrl}`);
  lines.push(`@authToken = ${authToken}`);
  lines.push('');

  // 2. Summary header
  lines.push('# ============================================================================');
  lines.push('# Mantis API Export');
  lines.push(`# Project: ${projectName}`);
  lines.push(`# Total Endpoints: ${sortedEndpoints.length} (Confirmed: ${confirmedCount}, Uncertain: ${uncertainEndpoints.length})`);
  lines.push('#');
  if (uncertainEndpoints.length > 0) {
    lines.push('# Uncertain Endpoints Summary:');
    for (const u of uncertainEndpoints) {
      const colPart = typeof u.provenance?.column === 'number' ? `:${u.provenance.column}` : '';
      const srcPart = u.provenance ? `, Source: ${u.provenance.filePath}:${u.provenance.line}${colPart}` : '';
      lines.push(`# - ${u.method} ${u.path} (Reason: ${u.confidenceReason ?? 'unknown'}${srcPart})`);
    }
  } else {
    lines.push('# No uncertain endpoints detected.');
  }
  lines.push('# ============================================================================');
  lines.push('');

  // 3. Prefix groups
  const sortedPrefixes = Array.from(groups.keys()).sort();
  for (let i = 0; i < sortedPrefixes.length; i++) {
    const prefix = sortedPrefixes[i]!;
    const endpointsInGroup = groups.get(prefix)!;

    lines.push('### ============================================================================');
    lines.push(`### ${prefix}`);
    lines.push('### ============================================================================');
    lines.push('');

    for (let j = 0; j < endpointsInGroup.length; j++) {
      const ep = endpointsInGroup[j]!;
      lines.push(formatHttpEndpoint(ep));
      lines.push('');
    }

    if (i < sortedPrefixes.length - 1) {
      lines.push('');
    }
  }

  return lines.join('\n');
}
