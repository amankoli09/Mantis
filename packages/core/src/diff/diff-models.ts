import type { ApiModel } from '../schema/model.js';
import type { Endpoint } from '../schema/endpoint.js';
import type { Diagnostic } from '../schema/diagnostics.js';
import {
  type ApiModelDiff,
  type EndpointDiffEntry,
  type EndpointParameterDiff,
  type DiffRiskFlag,
} from './types.js';

/**
 * Checks if authentication was relaxed (e.g. authenticated -> none, or confirmed auth guard removed).
 * Does not emit risk if base was not authenticated or if head simply lacked resolution without evidence.
 */
function isAuthRelaxed(
  fromAuth: { type: string; evidence?: unknown } | undefined,
  toAuth: { type: string; evidence?: unknown } | undefined,
  fromMiddleware?: Array<string | { name: string }>,
  toMiddleware?: Array<string | { name: string }>
): boolean {
  const fromType = fromAuth?.type ?? 'unknown';
  const toType = toAuth?.type ?? 'unknown';

  if (fromType === toType && fromAuth?.evidence && toAuth?.evidence) return false;

  const authenticatedTypes = new Set(['bearer', 'apiKey', 'cookie', 'custom']);
  const wasAuthenticated = authenticatedTypes.has(fromType);

  if (!wasAuthenticated) return false;

  // Case 1: Explicit removal of authentication
  if (toType === 'none') {
    return true;
  }

  // Case 2: Base had positive auth evidence (e.g. from an auth middleware),
  // and head no longer has that auth evidence or auth middleware guard
  if (fromAuth?.evidence) {
    if (toType === 'unknown' || !toAuth?.evidence) {
      // Check if middleware chain changed
      const getMwNames = (mws?: Array<string | { name: string }>) =>
        new Set((mws || []).map((m) => (typeof m === 'string' ? m : m.name)));
      const baseMws = getMwNames(fromMiddleware);
      const headMws = getMwNames(toMiddleware);

      // If an applied middleware was removed or dropped
      for (const m of baseMws) {
        if (!headMws.has(m)) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Ranks effects to detect escalation:
 * read (1) < unknown (2) < write (3) < destructive (4)
 */
function getEffectRank(effect: string): number {
  switch (effect) {
    case 'read':
      return 1;
    case 'unknown':
      return 2;
    case 'write':
      return 3;
    case 'destructive':
      return 4;
    default:
      return 2;
  }
}

function isEffectEscalated(fromEffect: string, toEffect: string): boolean {
  return getEffectRank(toEffect) > getEffectRank(fromEffect);
}

/**
 * Compares two ApiModels (base and head) and produces a deterministic ApiModelDiff.
 *
 * Rules:
 * - Endpoints are matched by composite identity (method, path).
 * - Provenance-only changes (file, line number, column) are strictly ignored and do not trigger diffs.
 * - Endpoints with changes in auth, effect, confidence, or parameters are reported as modified.
 * - Risk flags (MT-D001 through MT-D005) are evaluated deterministically.
 */
export function diffModels(base: ApiModel, head: ApiModel): ApiModelDiff {
  // Map endpoints by method + path (e.g. "GET /api/users")
  const baseMap = new Map<string, Endpoint>(
    base.endpoints.map((ep) => [`${ep.method} ${ep.path}`, ep])
  );
  const headMap = new Map<string, Endpoint>(
    head.endpoints.map((ep) => [`${ep.method} ${ep.path}`, ep])
  );

  const addedEndpoints: EndpointDiffEntry[] = [];
  const removedEndpoints: EndpointDiffEntry[] = [];
  const modifiedEndpoints: EndpointDiffEntry[] = [];
  const riskFlags: DiffRiskFlag[] = [];

  // 1. Detect Removed Endpoints (in base, not in head)
  for (const [key, baseEp] of baseMap) {
    if (!headMap.has(key)) {
      const removedEntry: EndpointDiffEntry = {
        id: baseEp.id,
        method: baseEp.method,
        path: baseEp.path,
        status: 'removed',
        riskFlags: [
          {
            code: 'MT-D001',
            category: 'breaking',
            severity: 'error',
            endpointId: baseEp.id,
            method: baseEp.method,
            path: baseEp.path,
            message: `Endpoint ${baseEp.method} ${baseEp.path} was removed`,
            source: {
              file: baseEp.provenance.filePath,
              line: baseEp.provenance.line,
            },
          },
        ],
      };
      removedEndpoints.push(removedEntry);
      riskFlags.push(...removedEntry.riskFlags);
    }
  }

  // 2. Detect Added & Modified Endpoints
  for (const [key, headEp] of headMap) {
    const baseEp = baseMap.get(key);

    if (!baseEp) {
      // Newly added endpoint
      addedEndpoints.push({
        id: headEp.id,
        method: headEp.method,
        path: headEp.path,
        status: 'added',
        riskFlags: [],
      });
      continue;
    }

    // Compare attributes, excluding provenance
    const endpointRisks: DiffRiskFlag[] = [];
    const headSource = {
      file: headEp.provenance.filePath,
      line: headEp.provenance.line,
    };

    // Auth change
    const baseAuthType = baseEp.auth?.type ?? 'unknown';
    const headAuthType = headEp.auth?.type ?? 'unknown';
    const authTypeChanged = baseAuthType !== headAuthType;
    const authRelaxed = isAuthRelaxed(
      baseEp.auth,
      headEp.auth,
      baseEp.middleware,
      headEp.middleware
    );

    if (authRelaxed) {
      endpointRisks.push({
        code: 'MT-D003',
        category: 'security',
        severity: 'error',
        endpointId: headEp.id,
        method: headEp.method,
        path: headEp.path,
        message: `Authentication relaxed on ${headEp.method} ${headEp.path}: changed from "${baseAuthType}" to "${headAuthType}"`,
        source: headSource,
        details: { from: baseAuthType, to: headAuthType },
      });
    }

    // Effect change
    const effectChanged = baseEp.effect !== headEp.effect;
    if (effectChanged && isEffectEscalated(baseEp.effect, headEp.effect)) {
      endpointRisks.push({
        code: 'MT-D004',
        category: 'security',
        severity: 'warning',
        endpointId: headEp.id,
        method: headEp.method,
        path: headEp.path,
        message: `Effect escalated on ${headEp.method} ${headEp.path}: escalated from "${baseEp.effect}" to "${headEp.effect}"`,
        source: headSource,
        details: { from: baseEp.effect, to: headEp.effect },
      });
    }

    // Confidence change
    const confidenceChanged = baseEp.confidence !== headEp.confidence;
    if (confidenceChanged && baseEp.confidence === 'confirmed' && headEp.confidence === 'uncertain') {
      endpointRisks.push({
        code: 'MT-D005',
        category: 'reliability',
        severity: 'warning',
        endpointId: headEp.id,
        method: headEp.method,
        path: headEp.path,
        message: `Confidence degraded on ${headEp.method} ${headEp.path}: changed from confirmed to uncertain (${headEp.confidenceReason ?? 'unresolved'})`,
        source: headSource,
        details: { from: 'confirmed', to: 'uncertain', reason: headEp.confidenceReason },
      });
    }

    // Compare parameters
    const baseParams = new Map(
      (baseEp.params || []).map((p) => [`${p.in}:${p.name}`, p])
    );
    const headParams = new Map(
      (headEp.params || []).map((p) => [`${p.in}:${p.name}`, p])
    );

    const paramDiffs: EndpointParameterDiff[] = [];

    // Check newly added params in head
    for (const [pKey, hParam] of headParams) {
      const bParam = baseParams.get(pKey);
      if (!bParam) {
        const isRequired = hParam.required === true;
        paramDiffs.push({
          name: hParam.name,
          in: hParam.in,
          kind: 'added',
          requiredChange: { from: false, to: hParam.required },
          typeChange: hParam.type ? { to: hParam.type } : undefined,
        });

        if (isRequired) {
          endpointRisks.push({
            code: 'MT-D002',
            category: 'breaking',
            severity: 'error',
            endpointId: headEp.id,
            method: headEp.method,
            path: headEp.path,
            message: `New required ${hParam.in} parameter "${hParam.name}" added to existing endpoint ${headEp.method} ${headEp.path}`,
            source: headSource,
            details: { paramName: hParam.name, location: hParam.in },
          });
        }
      } else {
        // Existing parameter: check if requiredness changed or type changed
        const reqChanged = bParam.required !== hParam.required;
        const typeChanged = bParam.type !== hParam.type;

        if (reqChanged || typeChanged) {
          paramDiffs.push({
            name: hParam.name,
            in: hParam.in,
            kind: 'modified',
            ...(reqChanged ? { requiredChange: { from: bParam.required, to: hParam.required } } : {}),
            ...(typeChanged ? { typeChange: { from: bParam.type, to: hParam.type } } : {}),
          });

          // If parameter was optional/unknown and became strictly required
          if (bParam.required !== true && hParam.required === true) {
            endpointRisks.push({
              code: 'MT-D002',
              category: 'breaking',
              severity: 'error',
              endpointId: headEp.id,
              method: headEp.method,
              path: headEp.path,
              message: `Existing ${hParam.in} parameter "${hParam.name}" became required on ${headEp.method} ${headEp.path}`,
              source: headSource,
              details: { paramName: hParam.name, location: hParam.in },
            });
          }
        }
      }
    }

    // Check removed parameters
    for (const [pKey, bParam] of baseParams) {
      if (!headParams.has(pKey)) {
        paramDiffs.push({
          name: bParam.name,
          in: bParam.in,
          kind: 'removed',
        });
      }
    }

    const hasParamChanges = paramDiffs.length > 0;

    const hasRisk = endpointRisks.length > 0;

    if (authTypeChanged || authRelaxed || effectChanged || confidenceChanged || hasParamChanges || hasRisk) {
      modifiedEndpoints.push({
        id: headEp.id,
        method: headEp.method,
        path: headEp.path,
        status: 'modified',
        changes: {
          ...(authTypeChanged ? { auth: { from: baseAuthType, to: headAuthType } } : {}),
          ...(effectChanged ? { effect: { from: baseEp.effect, to: headEp.effect } } : {}),
          ...(confidenceChanged
            ? { confidence: { from: baseEp.confidence, to: headEp.confidence } }
            : {}),
          ...(hasParamChanges ? { parameters: paramDiffs } : {}),
        },
        riskFlags: endpointRisks,
      });
      riskFlags.push(...endpointRisks);
    }
  }

  // Sort endpoints deterministically
  const cmp = (a: EndpointDiffEntry, b: EndpointDiffEntry) => {
    const methodCmp = a.method.localeCompare(b.method);
    if (methodCmp !== 0) return methodCmp;
    return a.path.localeCompare(b.path);
  };
  addedEndpoints.sort(cmp);
  removedEndpoints.sort(cmp);
  modifiedEndpoints.sort(cmp);

  // Sort risk flags deterministically: (code, method, path, message)
  riskFlags.sort((a, b) => {
    const codeCmp = a.code.localeCompare(b.code);
    if (codeCmp !== 0) return codeCmp;
    const methodCmp = a.method.localeCompare(b.method);
    if (methodCmp !== 0) return methodCmp;
    const pathCmp = a.path.localeCompare(b.path);
    if (pathCmp !== 0) return pathCmp;
    return a.message.localeCompare(b.message);
  });

  // Compare diagnostics
  const diagKey = (d: Diagnostic) =>
    `${d.code}:${d.file ?? ''}:${d.line ?? 0}:${d.message}`;
  const baseDiags = new Set((base.diagnostics || []).map(diagKey));
  const headDiags = new Set((head.diagnostics || []).map(diagKey));

  const addedDiagnostics = (head.diagnostics || []).filter((d) => !baseDiags.has(diagKey(d)));
  const resolvedDiagnostics = (base.diagnostics || []).filter((d) => !headDiags.has(diagKey(d)));

  // Compute summary metrics
  const breakingCount = riskFlags.filter((r) => r.category === 'breaking').length;
  const securityCount = riskFlags.filter((r) => r.category === 'security').length;
  const reliabilityCount = riskFlags.filter((r) => r.category === 'reliability').length;

  return {
    kind: 'api-model',
    summary: {
      totalBase: base.endpoints.length,
      totalHead: head.endpoints.length,
      added: addedEndpoints.length,
      removed: removedEndpoints.length,
      modified: modifiedEndpoints.length,
      breaking: breakingCount,
      security: securityCount,
      reliability: reliabilityCount,
    },
    addedEndpoints,
    removedEndpoints,
    modifiedEndpoints,
    riskFlags,
    addedDiagnostics,
    resolvedDiagnostics,
  };
}
