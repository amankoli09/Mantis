import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { scanProject } from '../../adapter-express/src/index.js';
import {
  analyzeAuthAudit,
  formatAuditJson,
  formatAuditMarkdown,
  formatAuditTerminal,
  RunnerConfigSchema,
  type RunnerConfig,
} from '../src/index.js';

const FIXTURE_PATH = path.resolve(__dirname, '../../../fixtures/auth-audit/app');

describe('Auth & Exposure Audit Engine (@mantis/core)', () => {
  it('groups all four exposure cases accurately without config', async () => {
    const model = await scanProject(FIXTURE_PATH);
    const report = analyzeAuthAudit(model);

    expect(report.summary.total).toBe(9);
    expect(report.summary.withAuthEvidence).toBe(4);
    expect(report.summary.noAuthEvidenceFound).toBe(5);

    // Without config, all mutating endpoints with no auth evidence are in reviewFirst (3: DELETE records, POST early-webhook, POST login)
    expect(report.summary.reviewFirst).toBe(3);
    expect(report.summary.intendedPublic).toBe(0);
    expect(report.summary.otherNoEvidence).toBe(2);

    // 1. Protected case: with auth evidence
    const protectedIds = report.withAuthEvidence.map((e) => e.id);
    expect(protectedIds).toEqual([
      'GET /api/profile',
      'GET /api/secured/items',
      'POST /api/secured/items',
      'PUT /api/profile',
    ]);
    for (const ep of report.withAuthEvidence) {
      expect(ep.authType).toBe('bearer');
      expect(ep.authEvidence).toBeDefined();
      expect(ep.status).toBe('auth evidence found');
    }

    // 2. Before-middleware ordering pitfall
    const earlyWebhook = report.reviewFirst.find((e) => e.id === 'POST /api/early-webhook');
    expect(earlyWebhook).toBeDefined();
    expect(earlyWebhook?.status).toBe('no evidence found');
    expect(earlyWebhook?.pitfall).toBe('before-middleware');
    expect(earlyWebhook?.pitfallDetails).toContain('registered before auth middleware');

    // 3. Sibling router ordering pitfall
    const siblingDelete = report.reviewFirst.find((e) => e.id === 'DELETE /api/unsecured/records/:id');
    expect(siblingDelete).toBeDefined();
    expect(siblingDelete?.status).toBe('no evidence found');
    expect(siblingDelete?.pitfall).toBe('sibling-router-without-auth');
    expect(siblingDelete?.pitfallDetails).toContain('sibling router mounted without auth');

    const siblingFeed = report.noAuthEvidence.find((e) => e.id === 'GET /api/unsecured/feed');
    expect(siblingFeed).toBeDefined();
    expect(siblingFeed?.status).toBe('no evidence found');
    expect(siblingFeed?.pitfall).toBe('sibling-router-without-auth');

    // 4. Standalone no evidence
    const health = report.noAuthEvidence.find((e) => e.id === 'GET /health');
    expect(health).toBeDefined();
    expect(health?.status).toBe('no evidence found');
  });

  it('excludes intended-public endpoints with reasons from reviewFirst and lists them separately', async () => {
    const model = await scanProject(FIXTURE_PATH);
    const config: RunnerConfig = RunnerConfigSchema.parse({
      baseUrl: 'http://localhost:3000',
      allowedEffects: ['read'],
      allowRemote: false,
      followRedirects: false,
      public: [
        {
          endpoint: 'POST /auth/login',
          reason: 'Public user authentication and token exchange',
        },
        {
          endpoint: 'GET /health',
          reason: 'Public service liveness and health probe',
        },
      ],
    });

    const report = analyzeAuthAudit(model, config);

    // POST /auth/login moved from reviewFirst to intendedPublic
    expect(report.summary.reviewFirst).toBe(2);
    expect(report.summary.intendedPublic).toBe(2);
    expect(report.summary.otherNoEvidence).toBe(1);

    const reviewFirstIds = report.reviewFirst.map((e) => e.id);
    expect(reviewFirstIds).toEqual([
      'DELETE /api/unsecured/records/:id',
      'POST /api/early-webhook',
    ]);

    const intendedPublicIds = report.intendedPublic.map((e) => e.id);
    expect(intendedPublicIds).toEqual([
      'GET /health',
      'POST /auth/login',
    ]);

    const login = report.intendedPublic.find((e) => e.id === 'POST /auth/login');
    expect(login?.publicReason).toBe('Public user authentication and token exchange');
    expect(login?.status).toBe('no evidence found');

    const otherNoEvidenceIds = report.noAuthEvidence.map((e) => e.id);
    expect(otherNoEvidenceIds).toEqual(['GET /api/unsecured/feed']);
  });

  it('enforces strict language: never says "has no auth" or "unprotected", always "no evidence found"', async () => {
    const model = await scanProject(FIXTURE_PATH);
    const report = analyzeAuthAudit(model);

    const terminalOutput = formatAuditTerminal(report, { noColor: true });
    const markdownOutput = formatAuditMarkdown(report);
    const jsonOutput = formatAuditJson(report);

    for (const output of [terminalOutput, markdownOutput, jsonOutput]) {
      // 1. Must never say an endpoint "has no auth"
      expect(output.toLowerCase()).not.toContain('has no auth');

      // 2. Must never use the word "unprotected"
      expect(output.toLowerCase()).not.toContain('unprotected');

      // 3. Must use the exact phrase "no evidence found"
      expect(output).toContain('no evidence found');
    }
  });

  it('produces deterministic output across multiple runs', async () => {
    const model = await scanProject(FIXTURE_PATH);
    const reportA = analyzeAuthAudit(model);
    const reportB = analyzeAuthAudit(model);

    expect(JSON.stringify(reportA)).toBe(JSON.stringify(reportB));
    expect(formatAuditMarkdown(reportA)).toBe(formatAuditMarkdown(reportB));
    expect(formatAuditTerminal(reportA, { noColor: true })).toBe(formatAuditTerminal(reportB, { noColor: true }));
  });
});
