import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanProject } from '../../packages/adapter-express/src/index.js';
import { parseOpenApiSpec, checkSpecVsModel, type Finding } from '../../packages/core/src/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..', '..');

describe('Check-Spec Golden Validation (fixtures/check-spec)', () => {
  const fixtureAppPath = resolve(REPO_ROOT, 'fixtures/check-spec/app');
  const specPath = resolve(REPO_ROOT, 'fixtures/check-spec/openapi.yaml');
  const expectedFindingsJsonPath = resolve(
    REPO_ROOT,
    'fixtures/check-spec/expected.findings.json'
  );

  it('scans fixture app, parses openapi.yaml, and matches expected golden findings exactly', async () => {
    const rawYaml = readFileSync(specPath, 'utf-8');
    const spec = parseOpenApiSpec(rawYaml, 'fixtures/check-spec/openapi.yaml');
    const model = await scanProject(fixtureAppPath);

    const result = checkSpecVsModel(spec, model, 'fixtures/check-spec/openapi.yaml');

    const rawExpected = readFileSync(expectedFindingsJsonPath, 'utf-8');
    const expectedFindings: Finding[] = JSON.parse(rawExpected);

    // 1. Total findings match
    expect(result.findings).toHaveLength(expectedFindings.length);

    // 2. All 6 rules are covered (MT-S001 through MT-S006)
    const ruleIds = result.findings.map((f) => f.ruleId).sort();
    expect(ruleIds).toEqual([
      'MT-S001',
      'MT-S002',
      'MT-S003',
      'MT-S004',
      'MT-S005',
      'MT-S006',
    ]);

    // 3. Verify each finding matches golden expectations
    for (let i = 0; i < expectedFindings.length; i++) {
      const actual = result.findings[i]!;
      const expected = expectedFindings[i]!;

      expect(actual.ruleId).toBe(expected.ruleId);
      expect(actual.severity).toBe(expected.severity);
      expect(actual.confidence).toBe(expected.confidence);
      expect(actual.endpointId).toBe(expected.endpointId);
      expect(actual.message).toBe(expected.message);
      expect(actual.evidence.request.method).toBe(expected.evidence.request.method);
      expect(actual.evidence.request.path).toBe(expected.evidence.request.path);
      expect(actual.source.file).toContain(expected.source.file);
    }

    // 4. Verify uncertain routes are separated and NOT reported as missing endpoints
    expect(result.uncertainEndpoints.length).toBeGreaterThan(0);
    const dynamicEp = result.uncertainEndpoints.find((e) =>
      e.path.includes('/api/dynamic')
    );
    expect(dynamicEp).toBeDefined();
    expect(dynamicEp?.confidence).toBe('uncertain');

    // No finding should reference the uncertain dynamic endpoint as MT-S001 or MT-S002
    const falselyReported = result.findings.filter((f) =>
      f.endpointId.includes('/api/dynamic')
    );
    expect(felyReported(falselyReported)).toBe(false);
  });
});

function felyReported(findings: Finding[]): boolean {
  return findings.length > 0;
}
