import { describe, it, expect } from 'vitest';
import {
  computeFindingFingerprint,
  computeDiagnosticFingerprint,
  filterFindings,
  filterDiagnostics,
  serializeDeterministicBaseline,
  parseBaseline,
  checkExpiredSuppressions,
  type Finding,
  type Diagnostic,
  type Baseline,
  type Suppression,
} from '../src/index.js';

describe('M3-04 Baseline & Suppressions Core Unit Tests', () => {
  const baseFinding: Finding = {
    ruleId: 'auth-enforced',
    severity: 'error',
    endpointId: 'GET /api/secure/data',
    message: 'Endpoint required authentication but responded without credentials',
    evidence: {
      request: {
        method: 'GET',
        path: '/api/secure/data',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'Mantis/0.1.0',
        },
      },
      response: {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'date': 'Thu, 23 Oct 2026 03:00:00 GMT',
        },
        bodySnippet: '{"secret":"data"}',
      },
    },
    source: {
      file: 'src/routes/secure.js',
      line: 42,
    },
    confidence: 'high',
  };

  it('criterion 1: a finding keeps its fingerprint when unrelated code above it moves lines', () => {
    const fp1 = computeFindingFingerprint(baseFinding);

    // Simulate 25 lines of comments or unrelated code added above handler
    const driftedFinding: Finding = {
      ...baseFinding,
      source: {
        file: 'src/routes/secure.js',
        line: 67, // shifted from 42 to 67
        fieldProvenance: {
          kind: 'resolved',
          filePath: 'src/routes/secure.js',
          line: 65,
        },
      },
    };

    const fp2 = computeFindingFingerprint(driftedFinding);
    expect(fp1).toBe(fp2);
  });

  it('criterion 1: fingerprint remains stable even if stack trace snippet has shifted line numbers', () => {
    const findingWithStack1: Finding = {
      ruleId: 'no-stack-trace-leak',
      severity: 'warning',
      endpointId: 'GET /api/debug',
      message: 'Stack trace leaked',
      evidence: {
        request: { method: 'GET', path: '/api/debug' },
        response: {
          status: 500,
          bodySnippet:
            'Error: Fail\n    at handleUser (/app/routes/user.js:25:10)\n    at Layer.handle (/app/node_modules/router.js:100:15)',
        },
      },
      source: { file: 'routes/user.js', line: 25 },
      confidence: 'high',
    };

    const findingWithStack2: Finding = {
      ...findingWithStack1,
      evidence: {
        ...findingWithStack1.evidence,
        response: {
          ...findingWithStack1.evidence.response,
          bodySnippet:
            'Error: Fail\n    at handleUser (/app/routes/user.js:45:10)\n    at Layer.handle (/app/node_modules/router.js:100:15)',
        },
      },
      source: { file: 'routes/user.js', line: 45 },
    };

    const fp1 = computeFindingFingerprint(findingWithStack1);
    const fp2 = computeFindingFingerprint(findingWithStack2);
    expect(fp1).toBe(fp2);
  });

  it('fingerprint changes if endpoint, rule, or evidence status changes', () => {
    const fpBase = computeFindingFingerprint(baseFinding);

    const fpDifferentEndpoint = computeFindingFingerprint({
      ...baseFinding,
      endpointId: 'POST /api/secure/data',
    });
    expect(fpDifferentEndpoint).not.toBe(fpBase);

    const fpDifferentRule = computeFindingFingerprint({
      ...baseFinding,
      ruleId: 'no-5xx-on-bad-input',
    });
    expect(fpDifferentRule).not.toBe(fpBase);

    const fpDifferentEvidence = computeFindingFingerprint({
      ...baseFinding,
      evidence: {
        ...baseFinding.evidence,
        response: { ...baseFinding.evidence.response, status: 500 },
      },
    });
    expect(fpDifferentEvidence).not.toBe(fpBase);
  });

  it('criterion 5: baseline file is byte-identical across two runs (deterministic sorted keys and arrays)', () => {
    const baseline: Baseline = {
      version: 1,
      findings: [
        {
          fingerprint: 'bbb222',
          ruleId: 'no-stack-trace-leak',
          endpointId: 'GET /api/debug',
          message: 'Stack leak',
        },
        {
          fingerprint: 'aaa111',
          ruleId: 'auth-enforced',
          endpointId: 'GET /api/admin',
          message: 'Auth bypassed',
        },
      ],
      diagnostics: [
        {
          fingerprint: 'zzz999',
          code: 'MT-R003',
          message: 'Dynamic path',
        },
        {
          fingerprint: 'mmm555',
          code: 'MT-I001',
          message: 'Unresolvable handler',
        },
      ],
    };

    const run1 = serializeDeterministicBaseline(baseline);
    const run2 = serializeDeterministicBaseline(baseline);

    expect(run1).toBe(run2);

    // Verify sorted keys
    const parsed = JSON.parse(run1);
    expect(parsed.findings[0].fingerprint).toBe('aaa111');
    expect(parsed.findings[1].fingerprint).toBe('bbb222');
    expect(parsed.diagnostics[0].fingerprint).toBe('mmm555');
    expect(parsed.diagnostics[1].fingerprint).toBe('zzz999');

    // Verify round-trip parsing
    const parsedBaseline = parseBaseline(run1);
    expect(parsedBaseline.findings.length).toBe(2);
    expect(parsedBaseline.diagnostics.length).toBe(2);
  });

  it('criterion 2 & 3: filtering findings correctly identifies active, baselined, and stale entries', () => {
    const finding1 = baseFinding;
    const fp1 = computeFindingFingerprint(finding1);

    const finding2: Finding = {
      ruleId: 'no-5xx-on-bad-input',
      severity: 'error',
      endpointId: 'POST /api/items',
      message: 'Unhandled 500',
      evidence: {
        request: { method: 'POST', path: '/api/items' },
        response: { status: 500 },
      },
      source: { file: 'routes/items.js', line: 10 },
      confidence: 'high',
    };

    // Baseline contains finding1 and a fixed historical finding
    const baseline: Baseline = {
      version: 1,
      findings: [
        {
          fingerprint: fp1,
          ruleId: finding1.ruleId,
          endpointId: finding1.endpointId,
          message: finding1.message,
        },
        {
          fingerprint: 'historical_fixed_fp_999',
          ruleId: 'no-stack-trace-leak',
          endpointId: 'GET /api/old',
          message: 'Old bug that got fixed',
        },
      ],
      diagnostics: [],
    };

    // Filter run with finding1 (baselined) and finding2 (new finding)
    const result = filterFindings([finding1, finding2], baseline);

    // finding2 is active (not in baseline)
    expect(result.activeFindings.length).toBe(1);
    expect(result.activeFindings[0].endpointId).toBe('POST /api/items');

    // finding1 is baselined
    expect(result.baselinedFindings.length).toBe(1);
    expect(result.baselinedFindings[0].endpointId).toBe('GET /api/secure/data');

    // Historical fixed finding is detected as stale
    expect(result.staleBaselineEntries.length).toBe(1);
    expect(result.staleBaselineEntries[0].fingerprint).toBe('historical_fixed_fp_999');
  });

  it('supports public endpoints exemption from auth-enforced finding', () => {
    const authFinding: Finding = {
      ruleId: 'auth-enforced',
      severity: 'error',
      endpointId: 'GET /api/public/health',
      message: 'Unauthenticated endpoint returned 200',
      evidence: {
        request: { method: 'GET', path: '/api/public/health' },
        response: { status: 200 },
      },
      source: { file: 'routes/health.js', line: 5 },
      confidence: 'high',
    };

    const publicEndpoints = [
      {
        endpoint: 'GET /api/public/health',
        reason: 'Health check probe intended to be public for load balancer',
      },
    ];

    const result = filterFindings([authFinding], undefined, [], publicEndpoints);

    expect(result.activeFindings.length).toBe(0);
    expect(result.suppressedFindings.length).toBe(1);
    expect(result.suppressedFindings[0].reason).toContain('load balancer');
  });

  it('criterion 4: suppression expiry check detects expired suppressions', () => {
    const suppressions: Suppression[] = [
      {
        rule: 'no-5xx-on-bad-input',
        reason: 'Temporary fix pending migration',
        expires: '2026-01-01',
      },
      {
        rule: 'auth-enforced',
        reason: 'Permanent dev exemption',
        expires: '2027-12-31',
      },
    ];

    const now = new Date('2026-10-23T00:00:00Z');
    const { expired, valid } = checkExpiredSuppressions(suppressions, now);

    expect(expired.length).toBe(1);
    expect(expired[0].rule).toBe('no-5xx-on-bad-input');
    expect(valid.length).toBe(1);
    expect(valid[0].rule).toBe('auth-enforced');
  });

  it('filters diagnostics against baseline for mantis scan', () => {
    const diag: Diagnostic = {
      code: 'MT-R003',
      severity: 'info',
      message: 'Route path uses dynamic runtime expression: routePath',
      file: 'routes/dynamic.js',
      line: 12,
    };
    const fp = computeDiagnosticFingerprint(diag);

    const baseline: Baseline = {
      version: 1,
      findings: [],
      diagnostics: [
        {
          fingerprint: fp,
          code: 'MT-R003',
          message: diag.message,
          file: diag.file,
        },
      ],
    };

    const result = filterDiagnostics([diag], baseline);
    expect(result.activeDiagnostics.length).toBe(0);
    expect(result.baselinedDiagnostics.length).toBe(1);
  });
});
