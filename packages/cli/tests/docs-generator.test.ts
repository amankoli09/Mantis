import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error - JavaScript script in root scripts/
import { generateCliReference, generateConfigReference, generateFindingsAndRulesReference } from '../../../scripts/generate-docs.js';
// @ts-expect-error - JavaScript script in root scripts/
import { markdownToHtml, DOCS_PAGES } from '../../../scripts/build-docs.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

describe('Documentation Generator and Freshness Invariants', () => {
  it('generates deterministic CLI Reference from CLI definitions', () => {
    const run1 = generateCliReference();
    const run2 = generateCliReference();
    expect(run1).toBe(run2);
    expect(run1).toContain('# CLI Reference (`mantis`)');
    expect(run1).toContain('mantis scan');
    expect(run1).toContain('mantis test');
    expect(run1).toContain('--openapi');
    expect(run1).toContain('--dry-run');
  });

  it('generates deterministic Configuration Reference from Zod schema', () => {
    const run1 = generateConfigReference();
    const run2 = generateConfigReference();
    expect(run1).toBe(run2);
    expect(run1).toContain('# Configuration Reference (`mantis.config.json`)');
    expect(run1).toContain('`baseUrl`');
    expect(run1).toContain('`allowedEffects`');
    expect(run1).toContain('`pathParamSamples`');
    expect(run1).toContain('`allowRemote`');
  });

  it('generates deterministic Findings and Rules Reference from diagnostics and oracles', () => {
    const run1 = generateFindingsAndRulesReference();
    const run2 = generateFindingsAndRulesReference();
    expect(run1).toBe(run2);
    expect(run1).toContain('# Findings and Rule Reference');
    expect(run1).toContain('`MT-P001`');
    expect(run1).toContain('`MT-R004`');
    expect(run1).toContain('`no-5xx-on-bad-input`');
    expect(run1).toContain('`auth-enforced`');
    expect(run1).toContain('`consistency/status-code-deviation`');
  });

  it('detects drift when committed generated files do not match generator output', () => {
    const committedCli = fs.readFileSync(
      path.join(repoRoot, 'docs/generated/cli-reference.md'),
      'utf-8',
    );
    expect(committedCli).toBe(generateCliReference());

    const committedConfig = fs.readFileSync(
      path.join(repoRoot, 'docs/generated/config-reference.md'),
      'utf-8',
    );
    expect(committedConfig).toBe(generateConfigReference());

    const committedRules = fs.readFileSync(
      path.join(repoRoot, 'docs/generated/findings-and-rules-reference.md'),
      'utf-8',
    );
    expect(committedRules).toBe(generateFindingsAndRulesReference());
  });

  it('correctly compiles markdown tables, headings, and links to accessible HTML', () => {
    const sampleMd = `
# Sample Title

Intro paragraph with \`inline code\` and **bold text**.

| Tool | Feature |
| :--- | :--- |
| Mantis | Fast |

- List item 1
- List item 2

[Compare link](compare.md)
`;
    const html = markdownToHtml(sampleMd);
    expect(html).toContain('<h1 id="sample-title" class="docs-heading">');
    expect(html).toContain('<table class="docs-table">');
    expect(html).toContain('<th>Tool</th>');
    expect(html).toContain('<td>Mantis</td>');
    expect(html).toContain('<code>inline code</code>');
    expect(html).toContain('<a href="compare.html">Compare link</a>');
  });

  it('includes all 12 required pages in DOCS_PAGES registry', () => {
    expect(DOCS_PAGES).toHaveLength(12);
    const slugs = DOCS_PAGES.map((p: { slug: string }) => p.slug);
    expect(slugs).toContain('index');
    expect(slugs).toContain('openapi');
    expect(slugs).toContain('how-scanning-works');
    expect(slugs).toContain('safety-model');
    expect(slugs).toContain('configuration');
    expect(slugs).toContain('cli-reference');
    expect(slugs).toContain('findings-and-rules');
    expect(slugs).toContain('troubleshooting');
    expect(slugs).toContain('faq');
    expect(slugs).toContain('known-limitations');
    expect(slugs).toContain('compare');
  });

  describe('Source-of-truth propagation', () => {
    it('propagates schema additions, defaults, and descriptions into generated config reference', async () => {
      const { z } = await import('zod');
      const { RunnerConfigSchema, RunnerAuthSchema, RunnerLimitsSchema } = await import(
        '../../../packages/core/dist/index.js'
      );

      const modifiedConfigSchema = RunnerConfigSchema.extend({
        experimentalFeatureEnabled: z
          .boolean()
          .default(true)
          .describe('Enable experimental dynamic AST tracing.'),
        targetClusters: z
          .array(z.string())
          .default(['us-east-1', 'eu-west-1'])
          .describe('Target deployment clusters for canary checks.'),
      });

      const output = generateConfigReference(
        modifiedConfigSchema,
        RunnerAuthSchema,
        RunnerLimitsSchema,
      );

      expect(output).toContain('`experimentalFeatureEnabled`');
      expect(output).toContain('`boolean`');
      expect(output).toContain('`true`');
      expect(output).toContain('Enable experimental dynamic AST tracing.');

      expect(output).toContain('`targetClusters`');
      expect(output).toContain('`string[]`');
      expect(output).toContain('`["us-east-1","eu-west-1"]`');
      expect(output).toContain('Target deployment clusters for canary checks.');
    });

    it('propagates diagnostics registry changes and custom descriptions into generated findings reference', async () => {
      const { DIAGNOSTICS_REGISTRY } = await import('../../../packages/core/dist/index.js');

      const customRegistry = {
        ...DIAGNOSTICS_REGISTRY,
        'MT-X999': {
          code: 'MT-X999',
          title: 'Custom Injected Test Diagnostic',
          defaultSeverity: 'warning',
          description: 'Custom dynamically injected diagnostic description for test verification.',
        },
      };

      const output = generateFindingsAndRulesReference(customRegistry);

      expect(output).toContain('`MT-X999`');
      expect(output).toContain('Custom Injected Test Diagnostic');
      expect(output).toContain('`warning`');
      expect(output).toContain(
        'Custom dynamically injected diagnostic description for test verification.',
      );
    });

    it('propagates oracles and distinguishes oracle IDs from emitted finding rule IDs', async () => {
      const customOracles = [
        {
          id: 'custom-security-oracle',
          name: 'Custom Security Validator',
          rules: [
            {
              ruleId: 'security/custom-finding-alpha',
              category: 'Security' as const,
              defaultSeverity: 'error' as const,
              defaultConfidence: 'high' as const,
              description: 'Custom security rule emitted by oracle.',
            },
            {
              ruleId: 'security/custom-finding-beta',
              category: 'Security' as const,
              defaultSeverity: 'warning' as const,
              defaultConfidence: 'medium' as const,
              description: 'Secondary finding emitted by the same oracle.',
            },
          ],
          judge: () => [],
        },
      ];

      const output = generateFindingsAndRulesReference(
        undefined,
        customOracles,
        [],
      );

      expect(output).toContain('`security/custom-finding-alpha`');
      expect(output).toContain('`security/custom-finding-beta`');
      expect(output).toContain('Custom security rule emitted by oracle.');
      expect(output).toContain('Secondary finding emitted by the same oracle.');
      // The oracle ID itself is not a rule ID
      expect(output).not.toContain('`custom-security-oracle`');
    });

    it('propagates cross-analysis rules from the shared source of truth registry', async () => {
      const { CROSS_ANALYSIS_RULES } = await import('../../../packages/core/dist/index.js');

      // Verify all keys from core CROSS_ANALYSIS_RULES appear in reference output
      const output = generateFindingsAndRulesReference();
      for (const [ruleId, ruleDef] of Object.entries(CROSS_ANALYSIS_RULES)) {
        expect(output).toContain(`\`${ruleId}\``);
        expect(output).toContain(ruleDef.description);
      }

      // Verify custom injected cross-analysis rule propagates
      const customCARules = {
        ...CROSS_ANALYSIS_RULES,
        'custom/contract-drift': {
          ruleId: 'custom/contract-drift',
          category: 'Consistency' as const,
          defaultSeverity: 'warning' as const,
          defaultConfidence: 'high' as const,
          description: 'Custom dynamically injected cross-analysis rule description.',
        },
      };

      const customOutput = generateFindingsAndRulesReference(
        undefined,
        [],
        customCARules,
      );
      expect(customOutput).toContain('`custom/contract-drift`');
      expect(customOutput).toContain('Custom dynamically injected cross-analysis rule description.');
    });

    it('ensures all BUILTIN_ORACLES define explicit rules metadata without falling back to generic rules', async () => {
      const { BUILTIN_ORACLES } = await import('../../../packages/core/dist/index.js');
      expect(BUILTIN_ORACLES.length).toBeGreaterThan(0);
      for (const oracle of BUILTIN_ORACLES) {
        expect(oracle.rules).toBeDefined();
        expect(Array.isArray(oracle.rules)).toBe(true);
        expect(oracle.rules!.length).toBeGreaterThan(0);
        for (const rule of oracle.rules!) {
          expect(rule.ruleId).toBeTruthy();
          expect(rule.description).toBeTruthy();
          expect(rule.category).toBeTruthy();
          expect(rule.defaultSeverity).toBeTruthy();
          expect(rule.defaultConfidence).toBeTruthy();
        }
      }
    });
  });
});
