import type { ApiModel } from '../schema/model.js';
import type { Endpoint, HttpMethod } from '../schema/endpoint.js';
import type { Finding } from '../schema/test-engine.js';
import type {
  ParsedSpec,
  ParsedSpecEndpoint,
  SpecCheckOptions,
  SpecCheckResult,
} from './types.js';
import { canonicalizePath } from './parser.js';

function matchesPath(
  specPath: string,
  codePath: string,
  basePaths: string[]
): boolean {
  const cSpec = canonicalizePath(specPath);
  const cCode = canonicalizePath(codePath);

  if (cSpec === cCode) return true;

  for (const bp of basePaths) {
    if (canonicalizePath(bp + cSpec) === cCode) return true;
    if (cSpec === canonicalizePath(bp + cCode)) return true;
    if (cSpec.startsWith(bp) && canonicalizePath(cSpec.slice(bp.length)) === cCode) return true;
    if (cCode.startsWith(bp) && canonicalizePath(cCode.slice(bp.length)) === cSpec) return true;
  }

  return false;
}

/**
 * Compares an OpenAPI 3.x specification with an extracted ApiModel from code.
 */
export function checkSpecVsModel(
  spec: ParsedSpec,
  model: ApiModel,
  specFile: string = 'openapi.yaml',
  options: SpecCheckOptions = {}
): SpecCheckResult {
  const basePaths = options.serverBasePath
    ? [options.serverBasePath]
    : spec.serverBasePaths;

  const findings: Finding[] = [];

  const uncertainEndpoints = model.endpoints.filter((e) => e.confidence === 'uncertain');
  const confirmedEndpoints = model.endpoints.filter((e) => e.confidence !== 'uncertain');

  // Track matched endpoints
  let matchedEndpointsCount = 0;
  const matchedSpecEndpoints = new Set<ParsedSpecEndpoint>();
  const matchedCodeEndpoints = new Set<Endpoint>();

  // 1. Identify pairs where Path AND Method match
  for (const codeEp of confirmedEndpoints) {
    for (const specEp of spec.endpoints) {
      if (
        matchesPath(specEp.path, codeEp.path, basePaths) &&
        specEp.method.toUpperCase() === codeEp.method.toUpperCase()
      ) {
        matchedSpecEndpoints.add(specEp);
        matchedCodeEndpoints.add(codeEp);
        matchedEndpointsCount++;

        // A. Check parameter mismatches
        // MT-S004: Parameter required by spec is never read in code
        for (const specParam of specEp.parameters) {
          if (specParam.required && specParam.in !== 'path') {
            const codeHasParam = codeEp.params.some(
              (cp) => cp.name.toLowerCase() === specParam.name.toLowerCase()
            );
            if (!codeHasParam) {
              findings.push({
                ruleId: 'MT-S004',
                severity: 'warning',
                confidence: 'high',
                confidenceReason:
                  'Parameter marked as required in OpenAPI specification is never referenced or accessed in Express handler',
                endpointId: codeEp.id,
                message: `Parameter "${specParam.name}" is required by OpenAPI spec on "${codeEp.id}", but is never read in code`,
                evidence: {
                  request: {
                    method: codeEp.method,
                    path: codeEp.path,
                  },
                  response: {
                    bodySnippet: `Required parameter "${specParam.name}" (${specParam.in}) not accessed in handler`,
                  },
                },
                source: {
                  file: codeEp.provenance.filePath,
                  line: codeEp.provenance.line,
                },
              });
            }
          }
        }

        // MT-S005: Parameter code reads that spec doesn't list
        for (const codeParam of codeEp.params) {
          const inSpecParams = specEp.parameters.some(
            (sp) => sp.name.toLowerCase() === codeParam.name.toLowerCase()
          );
          const inSpecBody =
            specEp.requestBodyProperties?.some(
              (prop) => prop.toLowerCase() === codeParam.name.toLowerCase()
            ) ?? false;

          if (!inSpecParams && !inSpecBody) {
            findings.push({
              ruleId: 'MT-S005',
              severity: 'warning',
              confidence: 'high',
              confidenceReason:
                'Parameter accessed by Express handler is not documented in OpenAPI operation parameters or requestBody schema',
              endpointId: codeEp.id,
              message: `Parameter "${codeParam.name}" is read in code on "${codeEp.id}", but is not listed in OpenAPI spec`,
              evidence: {
                request: {
                  method: codeEp.method,
                  path: codeEp.path,
                },
                response: {
                  bodySnippet: `Parameter "${codeParam.name}" read in code but omitted from OpenAPI spec`,
                },
              },
              source: {
                file: codeParam.provenance?.filePath ?? codeEp.provenance.filePath,
                line: codeParam.provenance?.line ?? codeEp.provenance.line,
              },
            });
          }
        }

        // B. Check Auth mismatch: MT-S006
        const specIsSecured =
          Array.isArray(specEp.security) &&
          specEp.security.length > 0 &&
          specEp.security.some((s) => Object.keys(s).length > 0);

        const codeHasAuth =
          codeEp.auth.type !== 'none' && codeEp.auth.type !== 'unknown';

        if (specIsSecured && !codeHasAuth) {
          const schemeNames = Object.keys(specEp.security![0] || {}).join(', ');
          findings.push({
            ruleId: 'MT-S006',
            severity: 'error',
            confidence: 'high',
            confidenceReason:
              'OpenAPI specification defines security requirements, but no authentication middleware or evidence was found in route handler chain',
            endpointId: codeEp.id,
            message: `OpenAPI spec declares "${codeEp.id}" as secured, but no authentication evidence was found in code`,
            evidence: {
              request: {
                method: codeEp.method,
                path: codeEp.path,
              },
              response: {
                bodySnippet: `Spec declares security schemes [${schemeNames}] but handler has no auth middleware`,
              },
            },
            source: {
              file: codeEp.provenance.filePath,
              line: codeEp.provenance.line,
            },
          });
        }
      }
    }
  }

  // 2. Identify MT-S003 (Method mismatch) where Path matches but Method differs
  for (const specEp of spec.endpoints) {
    if (matchedSpecEndpoints.has(specEp)) continue;

    // Check if there is an unmatched code endpoint on the same path
    const matchingCodeOnPath = confirmedEndpoints.find(
      (ce) => !matchedCodeEndpoints.has(ce) && matchesPath(specEp.path, ce.path, basePaths)
    );

    if (matchingCodeOnPath) {
      matchedSpecEndpoints.add(specEp);
      matchedCodeEndpoints.add(matchingCodeOnPath);

      findings.push({
        ruleId: 'MT-S003',
        severity: 'error',
        confidence: 'high',
        confidenceReason:
          'Path exists in both specification and codebase, but HTTP methods disagree',
        endpointId: `${specEp.method} ${canonicalizePath(matchingCodeOnPath.path)}`,
        message: `Method mismatch on path "${canonicalizePath(matchingCodeOnPath.path)}": OpenAPI spec defines ${specEp.method}, but code implements ${matchingCodeOnPath.method}`,
        evidence: {
          request: {
            method: specEp.method.toUpperCase() as HttpMethod,
            path: canonicalizePath(matchingCodeOnPath.path),
          },
          response: {
            bodySnippet: `Spec defines ${specEp.method} while code implements ${matchingCodeOnPath.method}`,
          },
        },
        source: {
          file: matchingCodeOnPath.provenance.filePath,
          line: matchingCodeOnPath.provenance.line,
        },
      });
    }
  }

  // 3. Identify MT-S001: Endpoint in code but missing from spec (undocumented)
  for (const codeEp of confirmedEndpoints) {
    if (matchedCodeEndpoints.has(codeEp)) continue;

    // Check if path matches any spec endpoint at all
    const pathInSpec = spec.endpoints.some((se) =>
      matchesPath(se.path, codeEp.path, basePaths)
    );
    if (!pathInSpec) {
      findings.push({
        ruleId: 'MT-S001',
        severity: 'warning',
        confidence: 'high',
        confidenceReason:
          'Route implemented in Express codebase is completely missing from the OpenAPI specification',
        endpointId: codeEp.id,
        message: `Endpoint "${codeEp.id}" is implemented in code but not documented in OpenAPI spec`,
        evidence: {
          request: {
            method: codeEp.method,
            path: codeEp.path,
          },
          response: {
            bodySnippet: 'Route implemented in code but missing from OpenAPI paths',
          },
        },
        source: {
          file: codeEp.provenance.filePath,
          line: codeEp.provenance.line,
        },
      });
    }
  }

  // 4. Identify MT-S002: Endpoint in spec but missing from code (stale or dead)
  for (const specEp of spec.endpoints) {
    if (matchedSpecEndpoints.has(specEp)) continue;

    // Check if path matches any code endpoint (confirmed or uncertain)
    const pathInConfirmed = confirmedEndpoints.some((ce) =>
      matchesPath(specEp.path, ce.path, basePaths)
    );
    const pathInUncertain = uncertainEndpoints.some((ue) =>
      matchesPath(specEp.path, ue.path, basePaths)
    );

    if (!pathInConfirmed && !pathInUncertain) {
      const canonicalPath = canonicalizePath(specEp.path);
      const epId = `${specEp.method} ${canonicalPath}`;
      findings.push({
        ruleId: 'MT-S002',
        severity: 'warning',
        confidence: 'high',
        confidenceReason:
          'Route declared in OpenAPI specification has no matching implementation in the Express codebase',
        endpointId: epId,
        message: `Endpoint "${epId}" is declared in OpenAPI spec but not implemented in code`,
        evidence: {
          request: {
            method: specEp.method.toUpperCase() as HttpMethod,
            path: canonicalPath,
          },
          response: {
            bodySnippet: 'Path declared in OpenAPI specification has no matching route in code',
          },
        },
        source: {
          file: specFile,
          line: specEp.line ?? 1,
        },
      });
    }
  }

  // Deterministically sort findings by ruleId then endpointId
  findings.sort((a, b) => {
    const ruleCmp = a.ruleId.localeCompare(b.ruleId);
    if (ruleCmp !== 0) return ruleCmp;
    return a.endpointId.localeCompare(b.endpointId);
  });

  const byRule: Record<string, number> = {};
  for (const f of findings) {
    byRule[f.ruleId] = (byRule[f.ruleId] ?? 0) + 1;
  }

  return {
    specFile,
    findings,
    uncertainEndpoints,
    summary: {
      matchedEndpoints: matchedEndpointsCount,
      totalFindings: findings.length,
      uncertainEndpointsCount: uncertainEndpoints.length,
      byRule,
    },
  };
}
