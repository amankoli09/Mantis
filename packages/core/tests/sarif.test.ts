import { describe, it, expect } from 'vitest';
import Ajv from 'ajv';
import sarifSchema from './schemas/sarif-schema-2.1.0.json' with { type: 'json' };
import {
  generateSarifFromModel,
  generateSarifFromReport,
  generateSarifFromDiff,
  computeDiffRiskFingerprint,
  computeDiagnosticFingerprint,
  normalizeRelativeFilePath,
  type ApiModel,
  type Report,
  type ApiModelDiff,
} from '../src/index.js';

describe('SARIF 2.1.0 Exporter Core Tests (M3-03)', () => {
  type ValidateFunctionWithErrors = ((data: unknown) => boolean) & { errors?: unknown[] | null };
  type AjvConstructor = new (opts?: Record<string, unknown>) => {
    compile: (s: unknown) => ValidateFunctionWithErrors;
  };
  const AjvClass = ((Ajv as unknown as { default?: AjvConstructor }).default ??
    Ajv) as unknown as AjvConstructor;
  const ajv = new AjvClass({ validateFormats: false, strict: false });
  const validateSarif = ajv.compile(sarifSchema);

  function assertValidSarif(log: unknown) {
    const valid = validateSarif(log);
    if (!valid) {
      console.error('AJV validation errors:', validateSarif.errors);
    }
    expect(valid).toBe(true);
  }

  describe('Schema Validity against OASIS SARIF 2.1.0 JSON Schema', () => {
    it('validates SARIF generated from ApiModel', () => {
      const model: ApiModel = {
        modelVersion: '1.2.0',
        project: {
          name: 'test-app',
          framework: 'express',
          language: 'javascript',
          root: 'src',
        },
        endpoints: [
          {
            id: 'GET /api/users',
            method: 'GET',
            path: '/api/users',
            auth: { type: 'none' },
            effect: 'read',
            confidence: 'confirmed',
            confidenceReason: null,
            params: [],
            responses: [
              {
                statusCode: 200,
                description: 'User list',
                contentType: 'application/json',
              },
            ],
            middleware: [],
            provenance: {
              kind: 'literal',
              filePath: 'src/routes/users.ts',
              line: 15,
            },
          },
        ],
        diagnostics: [
          {
            code: 'MT-I001',
            severity: 'warning',
            message: 'Route handler could not be statically resolved',
            file: 'src/routes/users.ts',
            line: 22,
          },
        ],
      };

      const sarif = generateSarifFromModel(model, { projectRoot: '/test/repo' });
      assertValidSarif(sarif);

      expect(sarif.version).toBe('2.1.0');
      expect(sarif.$schema).toContain('sarif-schema-2.1.0.json');
      expect(sarif.runs).toHaveLength(1);
      expect(sarif.runs[0].results).toHaveLength(1);
      expect(sarif.runs[0].results[0].ruleId).toBe('MT-I001');
      expect(sarif.runs[0].results[0].level).toBe('warning');
    });

    it('validates SARIF generated from Report', () => {
      const report: Report = {
        reportVersion: '1.0.0',
        meta: {
          generatedAt: '2026-10-25T12:00:00Z',
          durationMs: 5000,
        },
        results: [],
        findings: [
          {
            ruleId: 'auth-enforced',
            severity: 'error',
            endpointId: 'POST /api/admin/users',
            message: 'Endpoint lacks authentication enforcement',
            evidence: {
              request: {
                method: 'POST',
                path: '/api/admin/users',
                headers: {},
              },
              response: {
                status: 200,
                headers: {},
              },
            },
            source: {
              file: 'src/admin.ts',
              line: 45,
            },
            confidence: 'high',
          },
        ],
        summary: {
          total: 1,
          passed: 0,
          failed: 1,
          skipped: 0,
        },
      };

      const sarif = generateSarifFromReport(report, { projectRoot: '/test/repo' });
      assertValidSarif(sarif);
      expect(sarif.runs[0].results).toHaveLength(1);
      expect(sarif.runs[0].results[0].ruleId).toBe('auth-enforced');
      expect(sarif.runs[0].results[0].level).toBe('error');
    });

    it('validates SARIF generated from ApiModelDiff', () => {
      const diff: ApiModelDiff = {
        kind: 'api-model',
        summary: {
          totalBase: 1,
          totalHead: 2,
          added: 1,
          removed: 0,
          modified: 0,
          breaking: 0,
          security: 1,
          reliability: 0,
        },
        addedEndpoints: [],
        removedEndpoints: [],
        modifiedEndpoints: [],
        addedDiagnostics: [],
        resolvedDiagnostics: [],
        riskFlags: [
          {
            code: 'MT-D001',
            category: 'security',
            severity: 'warning',
            endpointId: 'POST /api/records',
            method: 'POST',
            path: '/api/records',
            message: 'New write/destructive endpoint with no authentication evidence',
            source: { file: 'src/routes/records.ts', line: 30 },
          },
        ],
      };

      const sarif = generateSarifFromDiff(diff, { projectRoot: '/test/repo' });
      assertValidSarif(sarif);
      expect(sarif.runs[0].results).toHaveLength(1);
      expect(sarif.runs[0].results[0].ruleId).toBe('MT-D001');
      expect(sarif.runs[0].results[0].level).toBe('warning');
    });
  });

  describe('Rule Catalog Completeness and Metadata', () => {
    it('contains all referenced ruleIds in tool.driver.rules with valid metadata and help links', () => {
      const model: ApiModel = {
        modelVersion: '1.2.0',
        project: {
          name: 'test-app',
          framework: 'express',
          language: 'javascript',
          root: 'src',
        },
        endpoints: [],
        diagnostics: [
          {
            code: 'MT-R003',
            severity: 'info',
            message: 'Dynamic route expression detected',
            file: 'src/app.ts',
            line: 10,
          },
        ],
      };

      const sarif = generateSarifFromModel(model);
      const rules = sarif.runs[0].tool.driver.rules ?? [];
      const ruleMap = new Map(rules.map((r) => [r.id, r]));

      for (const res of sarif.runs[0].results) {
        expect(ruleMap.has(res.ruleId)).toBe(true);
        const rule = ruleMap.get(res.ruleId)!;
        expect(rule.name).toBeDefined();
        expect(rule.shortDescription?.text).toBeDefined();
        expect(rule.fullDescription?.text).toBeDefined();
        expect(rule.helpUri).toMatch(/^https:\/\/mantis-api\.dev\/docs/);
      }
    });

    it('populates diff risk rules MT-D001 to MT-D005 with correct severities and documentation links', () => {
      const diff: ApiModelDiff = {
        kind: 'api-model',
        summary: {
          totalBase: 1,
          totalHead: 1,
          added: 0,
          removed: 0,
          modified: 0,
          breaking: 1,
          security: 1,
          reliability: 0,
        },
        addedEndpoints: [],
        removedEndpoints: [],
        modifiedEndpoints: [],
        addedDiagnostics: [],
        resolvedDiagnostics: [],
        riskFlags: [
          {
            code: 'MT-D001',
            category: 'breaking',
            severity: 'error',
            endpointId: 'POST /a',
            method: 'POST',
            path: '/a',
            message: 'msg',
          },
          {
            code: 'MT-D004',
            category: 'security',
            severity: 'warning',
            endpointId: 'DELETE /b',
            method: 'DELETE',
            path: '/b',
            message: 'msg',
          },
        ],
      };

      const sarif = generateSarifFromDiff(diff);
      const rules = sarif.runs[0].tool.driver.rules ?? [];
      const d001 = rules.find((r) => r.id === 'MT-D001');
      const d004 = rules.find((r) => r.id === 'MT-D004');

      expect(d001).toBeDefined();
      expect(d001?.defaultConfiguration?.level).toBe('error');
      expect(d001?.helpUri).toBe('https://mantis-api.dev/docs/findings-and-rules-reference.html#mt-d001');

      expect(d004).toBeDefined();
      expect(d004?.defaultConfiguration?.level).toBe('warning');
      expect(d004?.helpUri).toBe('https://mantis-api.dev/docs/findings-and-rules-reference.html#mt-d004');
    });
  });

  describe('Fingerprint Stability across Line Shifts and Runs', () => {
    it('maintains the same fingerprint when unrelated lines shift startLine', () => {
      const findingOriginal: Report['findings'][0] = {
        ruleId: 'auth-enforced',
        severity: 'error',
        endpointId: 'GET /api/secret',
        message: 'Endpoint missing auth',
        evidence: {
          request: { method: 'GET', path: '/api/secret', headers: {} },
          response: { status: 200, headers: {} },
        },
        source: {
          file: 'src/routes/secret.ts',
          line: 20,
        },
        confidence: 'high',
      };

      const findingShifted: Report['findings'][0] = {
        ...findingOriginal,
        source: {
          file: 'src/routes/secret.ts',
          line: 55, // shifted by 35 lines due to comments added above
        },
      };

      const report1: Report = {
        reportVersion: '1.0.0',
        results: [],
        findings: [findingOriginal],
        summary: { total: 1, passed: 0, failed: 1, skipped: 0 },
      };

      const report2: Report = {
        ...report1,
        findings: [findingShifted],
      };

      const sarif1 = generateSarifFromReport(report1);
      const sarif2 = generateSarifFromReport(report2);

      const fp1 = sarif1.runs[0].results[0].partialFingerprints?.['mantisFingerprint/v1'];
      const fp2 = sarif2.runs[0].results[0].partialFingerprints?.['mantisFingerprint/v1'];

      expect(fp1).toBeDefined();
      expect(fp2).toBeDefined();
      expect(fp1).toBe(fp2);

      // Verify that semantic fingerprints are never mislabeled as primaryLocationLineHash/v1
      expect(sarif1.runs[0].results[0].partialFingerprints?.['primaryLocationLineHash/v1']).toBeUndefined();
      expect(sarif2.runs[0].results[0].partialFingerprints?.['primaryLocationLineHash/v1']).toBeUndefined();
    });

    it('maintains diff risk fingerprint stability across line shifts and runs', () => {
      const risk1 = {
        code: 'MT-D001' as const,
        category: 'security' as const,
        severity: 'warning' as const,
        endpointId: 'POST /api/items',
        method: 'POST' as const,
        path: '/api/items',
        message: 'New write endpoint without auth',
        source: { file: 'src/routes/items.ts', line: 12 },
      };

      const risk2 = {
        ...risk1,
        source: { file: 'src/routes/items.ts', line: 99 }, // line shifted
      };

      const fp1 = computeDiffRiskFingerprint(risk1);
      const fp2 = computeDiffRiskFingerprint(risk2);

      expect(fp1).toBe(fp2);

      // SARIF diff export also preserves mantisFingerprint/v1 and omits primaryLocationLineHash/v1
      const diffSarif = generateSarifFromDiff({
        kind: 'api-model',
        summary: {
          totalBase: 1,
          totalHead: 1,
          added: 0,
          removed: 0,
          modified: 0,
          breaking: 0,
          security: 1,
          reliability: 0,
        },
        addedEndpoints: [],
        removedEndpoints: [],
        modifiedEndpoints: [],
        addedDiagnostics: [],
        resolvedDiagnostics: [],
        riskFlags: [risk1],
      });

      expect(diffSarif.runs[0].results[0].partialFingerprints?.['mantisFingerprint/v1']).toBe(fp1);
      expect(diffSarif.runs[0].results[0].partialFingerprints?.['primaryLocationLineHash/v1']).toBeUndefined();
    });
  });

  describe('Real Source Locations and Missing Location Handling', () => {
    it('omits locations array for locationless findings without fabricating fake lines', () => {
      const report: Report = {
        reportVersion: '1.0.0',
        results: [],
        findings: [
          {
            ruleId: 'live-route-not-in-code',
            severity: 'warning',
            endpointId: 'GET /legacy/unmapped',
            message: 'Endpoint responded at runtime but is not found in source code',
            evidence: {
              request: { method: 'GET', path: '/legacy/unmapped', headers: {} },
              response: { status: 200, headers: {} },
            },
            source: {
              file: '',
              line: 0,
            },
            confidence: 'high',
          },
        ],
        summary: { total: 1, passed: 0, failed: 1, skipped: 0 },
      };

      const sarif = generateSarifFromReport(report);
      assertValidSarif(sarif);

      const res = sarif.runs[0].results[0];
      // According to SARIF 2.1.0 §3.28.4: locations may be omitted if location is unknown
      expect(res.locations).toBeUndefined();
      expect(JSON.stringify(res)).not.toContain('"startLine":0');
      expect(JSON.stringify(res)).not.toContain('"startLine":1');
    });

    it('populates real normalized source locations and startLine when present', () => {
      const model: ApiModel = {
        modelVersion: '1.2.0',
        project: {
          name: 'test-app',
          framework: 'express',
          language: 'javascript',
          root: 'src',
        },
        endpoints: [],
        diagnostics: [
          {
            code: 'MT-I001',
            severity: 'warning',
            message: 'Route handler could not be statically resolved',
            file: '/absolute/path/to/project/src/controllers/user.controller.ts',
            line: 88,
          },
        ],
      };

      const sarif = generateSarifFromModel(model, {
        projectRoot: '/absolute/path/to/project',
      });
      assertValidSarif(sarif);

      const loc = sarif.runs[0].results[0].locations?.[0];
      expect(loc).toBeDefined();
      expect(loc?.physicalLocation?.artifactLocation.uri).toBe('src/controllers/user.controller.ts');
      expect(loc?.physicalLocation?.region?.startLine).toBe(88);
    });

    it('normalizes relative file paths without collapsing legitimate relative paths or concealing outside paths', () => {
      // 1. Materialized git ref paths extract repository-relative portion correctly
      expect(
        normalizeRelativeFilePath('/tmp/mantis-git-ref-ab12cd/src/routes/auth.js')
      ).toBe('src/routes/auth.js');
      expect(
        normalizeRelativeFilePath('/private/tmp/mantis-git-ref-ab12cd/src/routes/auth.js')
      ).toBe('src/routes/auth.js');

      // 2. Legitimate relative navigation (e.g. monorepo sibling packages) is NOT stripped
      expect(
        normalizeRelativeFilePath('../shared/utils.ts')
      ).toBe('../shared/utils.ts');
      expect(
        normalizeRelativeFilePath('../../common/config.json')
      ).toBe('../../common/config.json');

      // 3. Misleading path names that contain mantis-git-ref- but are NOT in the OS temp directory are preserved
      expect(
        normalizeRelativeFilePath('src/tests/fixtures/mantis-git-ref-mock/test.js')
      ).toBe('src/tests/fixtures/mantis-git-ref-mock/test.js');
      expect(
        normalizeRelativeFilePath('packages/core/mantis-git-ref-feature/index.ts')
      ).toBe('packages/core/mantis-git-ref-feature/index.ts');

      // 4. Paths outside baseDir remain intact and not concealed
      expect(
        normalizeRelativeFilePath('/var/log/app.log', '/Users/project')
      ).toBe('/var/log/app.log');

      // 5. Standard in-project paths with ./ and backslashes
      expect(
        normalizeRelativeFilePath('.\\src\\index.ts')
      ).toBe('src/index.ts');
      expect(
        normalizeRelativeFilePath('/workspace/app/src/index.ts', '/workspace/app')
      ).toBe('src/index.ts');
    });

    it('hashes nested details deterministically regardless of key insertion order and differentiates distinct nested payloads', () => {
      // Diagnostic with nested details in order A
      const diagA: Parameters<typeof computeDiagnosticFingerprint>[0] = {
        code: 'MT-I001',
        severity: 'warning',
        message: 'Ambiguous handler',
        file: 'src/handler.ts',
        line: 10,
        details: {
          b: 2,
          a: {
            z: 'end',
            y: [1, 2, 3],
            x: { beta: 'two', alpha: 'one' },
          },
        },
      };

      // Diagnostic with identical nested details inserted in different key order
      const diagB: Parameters<typeof computeDiagnosticFingerprint>[0] = {
        code: 'MT-I001',
        severity: 'warning',
        message: 'Ambiguous handler',
        file: 'src/handler.ts',
        line: 10,
        details: {
          a: {
            x: { alpha: 'one', beta: 'two' },
            z: 'end',
            y: [1, 2, 3],
          },
          b: 2,
        },
      };

      // Diagnostic with different nested value
      const diagC: Parameters<typeof computeDiagnosticFingerprint>[0] = {
        code: 'MT-I001',
        severity: 'warning',
        message: 'Ambiguous handler',
        file: 'src/handler.ts',
        line: 10,
        details: {
          b: 2,
          a: {
            z: 'different',
            y: [1, 2, 3],
            x: { beta: 'two', alpha: 'one' },
          },
        },
      };

      const fpA = computeDiagnosticFingerprint(diagA);
      const fpB = computeDiagnosticFingerprint(diagB);
      const fpC = computeDiagnosticFingerprint(diagC);

      // Equivalent objects with different key order must yield the exact same fingerprint
      expect(fpA).toBe(fpB);
      // Different nested details must yield different fingerprints
      expect(fpA).not.toBe(fpC);

      // Diff risk flags with nested details
      const riskA = {
        code: 'MT-D001',
        endpointId: 'POST /items',
        message: 'Risk message',
        source: { file: 'src/items.ts', line: 15 },
        details: {
          nested: { k2: 'v2', k1: 'v1' },
          outer: 100,
        },
      };
      const riskB = {
        code: 'MT-D001',
        endpointId: 'POST /items',
        message: 'Risk message',
        source: { file: 'src/items.ts', line: 15 },
        details: {
          outer: 100,
          nested: { k1: 'v1', k2: 'v2' },
        },
      };
      const riskC = {
        code: 'MT-D001',
        endpointId: 'POST /items',
        message: 'Risk message',
        source: { file: 'src/items.ts', line: 15 },
        details: {
          outer: 100,
          nested: { k1: 'v1-modified', k2: 'v2' },
        },
      };

      const riskFpA = computeDiffRiskFingerprint(riskA);
      const riskFpB = computeDiffRiskFingerprint(riskB);
      const riskFpC = computeDiffRiskFingerprint(riskC);

      expect(riskFpA).toBe(riskFpB);
      expect(riskFpA).not.toBe(riskFpC);
    });
  });
});
