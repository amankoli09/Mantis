import type { ApiModel } from '../schema/model.js';
import type { Endpoint, MiddlewareItem } from '../schema/endpoint.js';
import type { RunnerConfig } from '../schema/runner.js';
import { compareStrings } from '../helpers/endpoint-helpers.js';
import type {
  AuditedEndpoint,
  AuditReport,
  AuditSummary,
  OrderingPitfall,
} from './types.js';

/**
 * Normalizes intended-public endpoints from configuration.
 * Only entries with a non-empty reason are tracked as intended-public.
 */
function extractIntendedPublicMap(config?: RunnerConfig | null): Map<string, string> {
  const publicMap = new Map<string, string>();
  if (!config?.public) return publicMap;

  for (const entry of config.public) {
    if (typeof entry === 'object' && entry !== null && 'endpoint' in entry) {
      if (entry.reason && entry.reason.trim().length > 0) {
        publicMap.set(entry.endpoint.trim(), entry.reason.trim());
      }
    }
  }

  return publicMap;
}

/**
 * Checks if an endpoint has positive auth evidence.
 */
function hasPositiveAuthEvidence(endpoint: Endpoint): boolean {
  return Boolean(
    endpoint.auth &&
      endpoint.auth.evidence &&
      endpoint.auth.type !== 'unknown' &&
      endpoint.auth.type !== 'none'
  );
}

/**
 * Identifies ordering pitfalls for an endpoint without auth evidence.
 * 1. Before-middleware: registered before an auth middleware in the same file/router.
 * 2. Sibling-router: mounted on a parent where another sibling router has auth.
 */
function detectOrderingPitfall(
  endpoint: Endpoint,
  allEndpoints: Endpoint[]
): { pitfall?: OrderingPitfall; pitfallDetails?: string } {
  const endpointFile = endpoint.provenance?.filePath;
  const endpointLine = endpoint.provenance?.line ?? 0;

  // 1. Pitfall: Before-middleware in the same file/router
  // Look for any auth middleware registered in the same file after endpoint's line
  if (endpointFile) {
    for (const other of allEndpoints) {
      if (other.id === endpoint.id) continue;
      // Check if other endpoint has auth middleware registered in the same file
      for (const mw of other.middleware ?? []) {
        if (typeof mw === 'object' && mw.provenance?.filePath === endpointFile) {
          const mwLine = mw.provenance.line;
          if (mwLine > endpointLine) {
            // Check if our endpoint does NOT have this middleware
            const ourMwNames = new Set(
              (endpoint.middleware ?? []).map((m: MiddlewareItem) => (typeof m === 'string' ? m : m.name))
            );
            if (!ourMwNames.has(mw.name)) {
              return {
                pitfall: 'before-middleware',
                pitfallDetails: 'registered before auth middleware in the same router',
              };
            }
          }
        }
      }
    }
  }

  // 2. Pitfall: Sibling router mounted without auth middleware
  // Check if endpoint is mounted (has mountChain) and a sibling router has auth evidence
  if (endpoint.mountChain && endpoint.mountChain.length > 0) {
    const rootMount = endpoint.mountChain[0];
    for (const other of allEndpoints) {
      if (other.id === endpoint.id) continue;
      if (other.mountChain && other.mountChain.length > 0) {
        const otherRootMount = other.mountChain[0];
        // Same mount parent file, but different mount line (sibling mount)
        if (
          otherRootMount.filePath === rootMount.filePath &&
          otherRootMount.line !== rootMount.line
        ) {
          // If the sibling has auth evidence, this endpoint's router is a sibling mounted without auth
          if (hasPositiveAuthEvidence(other)) {
            return {
              pitfall: 'sibling-router-without-auth',
              pitfallDetails: 'sibling router mounted without auth middleware',
            };
          }
        }
      }
    }
  }

  return {};
}

/**
 * Analyzes an ApiModel statically to produce an AuditReport.
 * Never performs network requests.
 * Uses strict terminology: always "no evidence found", never "unprotected" or "public" (unless intended-public with reason).
 */
export function analyzeAuthAudit(
  model: ApiModel,
  config?: RunnerConfig | null
): AuditReport {
  const publicMap = extractIntendedPublicMap(config);

  const reviewFirst: AuditedEndpoint[] = [];
  const noAuthEvidence: AuditedEndpoint[] = [];
  const intendedPublic: AuditedEndpoint[] = [];
  const withAuthEvidence: AuditedEndpoint[] = [];

  for (const endpoint of model.endpoints) {
    const hasAuth = hasPositiveAuthEvidence(endpoint);
    const provenance = {
      filePath: endpoint.provenance?.filePath ?? 'unknown',
      line: endpoint.provenance?.line ?? 0,
      column: endpoint.provenance?.column,
    };

    if (hasAuth) {
      withAuthEvidence.push({
        id: endpoint.id,
        method: endpoint.method,
        path: endpoint.path,
        effect: endpoint.effect,
        provenance,
        classification: 'with-auth-evidence',
        status: 'auth evidence found',
        authType: endpoint.auth.type,
        authEvidence: endpoint.auth.evidence
          ? {
              filePath: endpoint.auth.evidence.filePath,
              line: endpoint.auth.evidence.line,
              signal: endpoint.auth.evidence.signal,
            }
          : undefined,
      });
      continue;
    }

    // No auth evidence found
    const { pitfall, pitfallDetails } = detectOrderingPitfall(endpoint, model.endpoints);
    const publicReason = publicMap.get(endpoint.id);

    if (publicReason) {
      intendedPublic.push({
        id: endpoint.id,
        method: endpoint.method,
        path: endpoint.path,
        effect: endpoint.effect,
        provenance,
        classification: 'intended-public',
        status: 'no evidence found',
        publicReason,
        pitfall,
        pitfallDetails,
      });
      continue;
    }

    const isMutating =
      endpoint.effect === 'write' ||
      endpoint.effect === 'destructive' ||
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(endpoint.method);

    if (isMutating) {
      reviewFirst.push({
        id: endpoint.id,
        method: endpoint.method,
        path: endpoint.path,
        effect: endpoint.effect,
        provenance,
        classification: 'review-first',
        status: 'no evidence found',
        pitfall,
        pitfallDetails,
      });
    } else {
      noAuthEvidence.push({
        id: endpoint.id,
        method: endpoint.method,
        path: endpoint.path,
        effect: endpoint.effect,
        provenance,
        classification: 'no-auth-evidence',
        status: 'no evidence found',
        pitfall,
        pitfallDetails,
      });
    }
  }

  // Deterministic sorting across all groups
  const sortFn = (a: AuditedEndpoint, b: AuditedEndpoint) => compareStrings(a.id, b.id);
  reviewFirst.sort(sortFn);
  noAuthEvidence.sort(sortFn);
  intendedPublic.sort(sortFn);
  withAuthEvidence.sort(sortFn);

  const summary: AuditSummary = {
    total: model.endpoints.length,
    withAuthEvidence: withAuthEvidence.length,
    noAuthEvidenceFound: reviewFirst.length + intendedPublic.length + noAuthEvidence.length,
    reviewFirst: reviewFirst.length,
    intendedPublic: intendedPublic.length,
    otherNoEvidence: noAuthEvidence.length,
  };

  return {
    summary,
    reviewFirst,
    noAuthEvidence,
    intendedPublic,
    withAuthEvidence,
  };
}
