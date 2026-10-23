import type { Finding } from '../schema/test-engine.js';
import type { Diagnostic } from '../schema/diagnostics.js';
import type { Suppression, PublicEndpoint } from '../schema/runner.js';
import type { Baseline, BaselineFindingEntry, BaselineDiagnosticEntry } from './schema.js';
import { computeFindingFingerprint, computeDiagnosticFingerprint } from './fingerprint.js';

export interface FindingFilterResult {
  activeFindings: Finding[];
  baselinedFindings: Finding[];
  suppressedFindings: Array<{ finding: Finding; reason: string }>;
  staleBaselineEntries: BaselineFindingEntry[];
}

export interface DiagnosticFilterResult {
  activeDiagnostics: Diagnostic[];
  baselinedDiagnostics: Diagnostic[];
  suppressedDiagnostics: Array<{ diagnostic: Diagnostic; reason: string }>;
  staleBaselineEntries: BaselineDiagnosticEntry[];
}

function normalizePublicEndpointId(entry: string | PublicEndpoint): { endpoint: string; reason: string } {
  if (typeof entry === 'string') {
    return { endpoint: entry, reason: 'Declared as intended public endpoint in configuration' };
  }
  return entry;
}

function matchesSuppression(
  finding: Finding,
  fingerprint: string,
  suppression: Suppression,
): boolean {
  // 1. Match by exact fingerprint
  if (suppression.fingerprint && suppression.fingerprint === fingerprint) {
    return true;
  }

  // 2. Match by ruleId
  if (suppression.rule && suppression.rule === finding.ruleId) {
    // If endpoint is also specified, both must match
    if (suppression.endpoint) {
      return suppression.endpoint === finding.endpointId;
    }
    return true;
  }

  // 3. Match by endpoint alone
  if (suppression.endpoint && !suppression.rule && suppression.endpoint === finding.endpointId) {
    return true;
  }

  return false;
}

/**
 * Filters a list of Findings against active suppressions and baseline entries.
 */
export function filterFindings(
  findings: Finding[],
  baseline?: Baseline,
  suppressions: Suppression[] = [],
  publicEndpoints: Array<string | PublicEndpoint> = [],
): FindingFilterResult {
  const activeFindings: Finding[] = [];
  const baselinedFindings: Finding[] = [];
  const suppressedFindings: Array<{ finding: Finding; reason: string }> = [];

  const baselineMap = new Map<string, BaselineFindingEntry>();
  if (baseline && baseline.findings) {
    for (const entry of baseline.findings) {
      baselineMap.set(entry.fingerprint, entry);
    }
  }

  const matchedBaselineFps = new Set<string>();

  // Process public endpoints map
  const publicList = publicEndpoints.map(normalizePublicEndpointId);

  for (const finding of findings) {
    const fp = computeFindingFingerprint(finding);

    // 1. Check if public endpoint suppresses auth-enforced finding
    if (finding.ruleId === 'auth-enforced') {
      const publicMatch = publicList.find((p) => p.endpoint === finding.endpointId);
      if (publicMatch) {
        suppressedFindings.push({ finding, reason: publicMatch.reason });
        continue;
      }
    }

    // 2. Check configuration suppressions
    const matchedSuppression = suppressions.find((s) => matchesSuppression(finding, fp, s));
    if (matchedSuppression) {
      suppressedFindings.push({ finding, reason: matchedSuppression.reason });
      continue;
    }

    // 3. Check baseline
    if (baselineMap.has(fp)) {
      matchedBaselineFps.add(fp);
      baselinedFindings.push(finding);
      continue;
    }

    // 4. Otherwise, finding is active
    activeFindings.push(finding);
  }

  // 5. Detect stale baseline entries (baselined findings that no longer appear)
  const staleBaselineEntries: BaselineFindingEntry[] = [];
  if (baseline && baseline.findings) {
    for (const entry of baseline.findings) {
      if (!matchedBaselineFps.has(entry.fingerprint)) {
        staleBaselineEntries.push(entry);
      }
    }
  }

  return {
    activeFindings,
    baselinedFindings,
    suppressedFindings,
    staleBaselineEntries,
  };
}

/**
 * Filters AST Diagnostics against baseline and suppressions.
 */
export function filterDiagnostics(
  diagnostics: Diagnostic[],
  baseline?: Baseline,
  suppressions: Suppression[] = [],
  baseDir?: string,
): DiagnosticFilterResult {
  const activeDiagnostics: Diagnostic[] = [];
  const baselinedDiagnostics: Diagnostic[] = [];
  const suppressedDiagnostics: Array<{ diagnostic: Diagnostic; reason: string }> = [];

  const baselineMap = new Map<string, BaselineDiagnosticEntry>();
  if (baseline && baseline.diagnostics) {
    for (const entry of baseline.diagnostics) {
      baselineMap.set(entry.fingerprint, entry);
    }
  }

  const matchedBaselineFps = new Set<string>();

  for (const diag of diagnostics) {
    const fp = computeDiagnosticFingerprint(diag, baseDir);

    // 1. Check suppression by rule code
    const matchedSuppression = suppressions.find(
      (s) => s.rule === diag.code || s.fingerprint === fp,
    );
    if (matchedSuppression) {
      suppressedDiagnostics.push({ diagnostic: diag, reason: matchedSuppression.reason });
      continue;
    }

    // 2. Check baseline
    if (baselineMap.has(fp)) {
      matchedBaselineFps.add(fp);
      baselinedDiagnostics.push(diag);
      continue;
    }

    activeDiagnostics.push(diag);
  }

  const staleBaselineEntries: BaselineDiagnosticEntry[] = [];
  if (baseline && baseline.diagnostics) {
    for (const entry of baseline.diagnostics) {
      if (!matchedBaselineFps.has(entry.fingerprint)) {
        staleBaselineEntries.push(entry);
      }
    }
  }

  return {
    activeDiagnostics,
    baselinedDiagnostics,
    suppressedDiagnostics,
    staleBaselineEntries,
  };
}
