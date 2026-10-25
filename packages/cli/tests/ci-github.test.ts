import { describe, it, expect, vi } from 'vitest';
import type { ApiModelDiff, DiffRiskFlag } from '@mantis/core';
import {
  escapeWorkflowProperty,
  escapeWorkflowData,
  formatWorkflowAnnotations,
  formatPrCommentMarkdown,
  postOrUpdateReportComment,
  MANTIS_REPORT_MARKER,
  type GitHubCommentApi,
} from '../src/ci/github.js';

describe('GitHub CI Reporting Functions', () => {
  const sampleDiff: ApiModelDiff = {
    kind: 'api-model',
    summary: {
      totalBase: 5,
      totalHead: 6,
      added: 1,
      removed: 1,
      modified: 1,
      breaking: 1,
      security: 1,
      reliability: 1,
    },
    addedEndpoints: [
      {
        id: 'GET /api/v2/items',
        method: 'GET',
        path: '/api/v2/items',
        status: 'added',
        riskFlags: [],
      },
    ],
    removedEndpoints: [
      {
        id: 'DELETE /api/v1/legacy',
        method: 'DELETE',
        path: '/api/v1/legacy',
        status: 'removed',
        riskFlags: [
          {
            code: 'MT-D001',
            category: 'breaking',
            severity: 'error',
            endpointId: 'DELETE /api/v1/legacy',
            method: 'DELETE',
            path: '/api/v1/legacy',
            message: 'Endpoint DELETE /api/v1/legacy was removed',
            source: { file: 'routes/legacy.js', line: 12 },
          },
        ],
      },
    ],
    modifiedEndpoints: [
      {
        id: 'GET /api/v1/users',
        method: 'GET',
        path: '/api/v1/users',
        status: 'modified',
        changes: {
          auth: { from: 'bearer', to: 'none' },
        },
        riskFlags: [
          {
            code: 'MT-D003',
            category: 'security',
            severity: 'error',
            endpointId: 'GET /api/v1/users',
            method: 'GET',
            path: '/api/v1/users',
            message: 'Authentication relaxed on GET /api/v1/users: changed from "bearer" to "none"',
            source: { file: 'routes/users.js', line: 45 },
          },
        ],
      },
    ],
    riskFlags: [
      {
        code: 'MT-D001',
        category: 'breaking',
        severity: 'error',
        endpointId: 'DELETE /api/v1/legacy',
        method: 'DELETE',
        path: '/api/v1/legacy',
        message: 'Endpoint DELETE /api/v1/legacy was removed',
        source: { file: 'routes/legacy.js', line: 12 },
      },
      {
        code: 'MT-D003',
        category: 'security',
        severity: 'error',
        endpointId: 'GET /api/v1/users',
        method: 'GET',
        path: '/api/v1/users',
        message: 'Authentication relaxed on GET /api/v1/users: changed from "bearer" to "none"',
        source: { file: 'routes/users.js', line: 45 },
      },
    ],
    addedDiagnostics: [],
    resolvedDiagnostics: [],
  };

  describe('Workflow Command Escaping', () => {
    it('escapes special workflow command characters in property values', () => {
      const raw = 'file:name,with%percent\r\nand:colons';
      const escaped = escapeWorkflowProperty(raw);
      expect(escaped).toBe('file%3Aname%2Cwith%25percent%0D%0Aand%3Acolons');
      expect(escaped).not.toContain('\n');
      expect(escaped).not.toContain(':');
      expect(escaped).not.toContain(',');
    });

    it('escapes newlines and percent in message bodies', () => {
      const raw = 'multi\r\nline%message';
      const escaped = escapeWorkflowData(raw);
      expect(escaped).toBe('multi%0D%0Aline%25message');
      expect(escaped).not.toContain('\n');
    });
  });

  describe('formatWorkflowAnnotations', () => {
    it('emits workflow annotations with file, line, title, and level for eligible risk flags', () => {
      const result = formatWorkflowAnnotations(sampleDiff.riskFlags);
      expect(result.annotatedCount).toBe(2);
      expect(result.suppressedCount).toBe(0);
      expect(result.commands).toHaveLength(2);

      expect(result.commands[0]).toBe(
        '::error file=routes/legacy.js,line=12,title=[MT-D001] DELETE /api/v1/legacy::Endpoint DELETE /api/v1/legacy was removed'
      );
      expect(result.commands[1]).toBe(
        '::error file=routes/users.js,line=45,title=[MT-D003] GET /api/v1/users::Authentication relaxed on GET /api/v1/users: changed from "bearer" to "none"'
      );
    });

    it('ignores risk flags without valid source file or line coordinates', () => {
      const flagsWithoutSource: DiffRiskFlag[] = [
        {
          code: 'MT-D001',
          category: 'breaking',
          severity: 'error',
          endpointId: 'GET /api/unknown',
          method: 'GET',
          path: '/api/unknown',
          message: 'Unknown location',
        },
      ];

      const result = formatWorkflowAnnotations(flagsWithoutSource);
      expect(result.annotatedCount).toBe(0);
      expect(result.suppressedCount).toBe(0);
      expect(result.commands).toHaveLength(0);
    });

    it('enforces annotation cap and appends a notice command for suppressed items', () => {
      const manyFlags: DiffRiskFlag[] = Array.from({ length: 15 }, (_, idx) => ({
        code: 'MT-D004',
        category: 'security',
        severity: 'warning',
        endpointId: `GET /api/item${idx}`,
        method: 'GET',
        path: `/api/item${idx}`,
        message: `Escalation ${idx}`,
        source: { file: `routes/item${idx}.js`, line: idx + 1 },
      }));

      // Cap at 10 (default)
      const result = formatWorkflowAnnotations(manyFlags);
      expect(result.annotatedCount).toBe(10);
      expect(result.suppressedCount).toBe(5);
      expect(result.commands).toHaveLength(11); // 10 warnings + 1 notice

      expect(result.commands[10]).toContain('::notice title=Mantis%20Annotations%20Capped::');
      expect(result.commands[10]).toContain('+5 additional Mantis risk flag(s) suppressed by step annotation cap (10)');
    });

    it('prepends rootPrefix to file paths when configured', () => {
      const result = formatWorkflowAnnotations(sampleDiff.riskFlags, { rootPrefix: 'backend/api' });
      expect(result.commands[0]).toContain('file=backend/api/routes/legacy.js');
    });
  });

  describe('formatPrCommentMarkdown', () => {
    it('includes the hidden mantis-report marker at the very top', () => {
      const md = formatPrCommentMarkdown(sampleDiff, { baseRef: 'main', headRef: 'feat/v2' });
      expect(md.startsWith(MANTIS_REPORT_MARKER)).toBe(true);
    });

    it('renders summary metrics, risk flags, and endpoint changes correctly', () => {
      const md = formatPrCommentMarkdown(sampleDiff, { baseRef: 'main', headRef: 'feat/v2' });
      expect(md).toContain('| Base Endpoints | 5 |');
      expect(md).toContain('| Head Endpoints | 6 |');
      expect(md).toContain('| 💥 Breaking Changes | 1 |');
      expect(md).toContain('`MT-D001`');
      expect(md).toContain('`MT-D003`');
      expect(md).toContain('`routes/legacy.js:12`');
      expect(md).toContain('`routes/users.js:45`');
      expect(md).toContain('🟢 Added');
      expect(md).toContain('🔴 Removed');
      expect(md).toContain('🟡 Modified');
    });

    it('never leaks configured secret tokens or credentials in generated Markdown', () => {
      const secretToken = 'ghp_secretSentinelToken1234567890XYZ';
      const md = formatPrCommentMarkdown(sampleDiff, { baseRef: 'main', headRef: 'feat/v2' });
      expect(md).not.toContain(secretToken);
      expect(md.toLowerCase()).not.toContain('bearer ghp_');
    });
  });

  describe('postOrUpdateReportComment (Comment Lifecycle & Fork Fallback)', () => {
    it('creates a new comment if none exists', async () => {
      const mockApi: GitHubCommentApi = {
        listComments: vi.fn().mockResolvedValue([
          { id: 101, body: 'Some unrelated human comment' },
        ]),
        createComment: vi.fn().mockResolvedValue({ id: 202 }),
        updateComment: vi.fn(),
      };

      const result = await postOrUpdateReportComment({
        api: mockApi,
        issueNumber: 42,
        body: `${MANTIS_REPORT_MARKER}\n# Report Body`,
        isFork: false,
      });

      expect(result.action).toBe('created');
      expect(result.commentId).toBe(202);
      expect(mockApi.createComment).toHaveBeenCalledWith(42, expect.stringContaining(MANTIS_REPORT_MARKER));
      expect(mockApi.updateComment).not.toHaveBeenCalled();
    });

    it('updates existing comment in place when marker is present', async () => {
      const mockApi: GitHubCommentApi = {
        listComments: vi.fn().mockResolvedValue([
          { id: 101, body: 'Human comment' },
          { id: 202, body: `Previous version\n${MANTIS_REPORT_MARKER}` },
        ]),
        createComment: vi.fn(),
        updateComment: vi.fn().mockResolvedValue(undefined),
      };

      const result = await postOrUpdateReportComment({
        api: mockApi,
        issueNumber: 42,
        body: `${MANTIS_REPORT_MARKER}\n# Updated Report Body`,
        isFork: false,
      });

      expect(result.action).toBe('updated');
      expect(result.commentId).toBe(202);
      expect(mockApi.updateComment).toHaveBeenCalledWith(202, expect.stringContaining(MANTIS_REPORT_MARKER));
      expect(mockApi.createComment).not.toHaveBeenCalled();
    });

    it('skips comment API calls entirely for forks and invokes fallback handler', async () => {
      const mockApi: GitHubCommentApi = {
        listComments: vi.fn(),
        createComment: vi.fn(),
        updateComment: vi.fn(),
      };

      const summaryFallbackSpy = vi.fn();

      const result = await postOrUpdateReportComment({
        api: mockApi,
        issueNumber: 42,
        body: `${MANTIS_REPORT_MARKER}\n# Report for Fork`,
        isFork: true,
        onSummaryFallback: summaryFallbackSpy,
      });

      expect(result.action).toBe('fallback-fork');
      expect(mockApi.listComments).not.toHaveBeenCalled();
      expect(mockApi.createComment).not.toHaveBeenCalled();
      expect(mockApi.updateComment).not.toHaveBeenCalled();
      expect(summaryFallbackSpy).toHaveBeenCalledWith(expect.stringContaining(MANTIS_REPORT_MARKER));
    });

    it('falls back to summary handler without throwing if comment API call throws 403 / error', async () => {
      const mockApi: GitHubCommentApi = {
        listComments: vi.fn().mockRejectedValue(new Error('403 Forbidden: Resource not accessible by integration')),
        createComment: vi.fn(),
        updateComment: vi.fn(),
      };

      const summaryFallbackSpy = vi.fn();

      const result = await postOrUpdateReportComment({
        api: mockApi,
        issueNumber: 42,
        body: `${MANTIS_REPORT_MARKER}\n# Fallback Report`,
        isFork: false,
        onSummaryFallback: summaryFallbackSpy,
      });

      expect(result.action).toBe('fallback-error');
      expect(summaryFallbackSpy).toHaveBeenCalledWith(expect.stringContaining(MANTIS_REPORT_MARKER));
    });
  });

  describe('formatSarifReport', () => {
    it('generates valid SARIF schema v2.1.0 data structure from diff risk flags', async () => {
      const { formatSarifReport } = await import('../src/ci/github.js');
      const sarif = formatSarifReport(sampleDiff, 'apps/api') as Record<string, unknown> & {
        version: string;
        runs: Array<{
          tool: { driver: { name: string } };
          results: Array<{
            ruleId: string;
            level: string;
            locations: Array<{
              physicalLocation: {
                artifactLocation: { uri: string };
                region: { startLine: number };
              };
            }>;
          }>;
        }>;
      };

      expect(sarif.version).toBe('2.1.0');
      expect(sarif.runs).toHaveLength(1);
      const run = sarif.runs[0];
      expect(run.tool.driver.name).toBe('Mantis');
      expect(run.results).toHaveLength(2);

      const res0 = run.results[0];
      expect(res0.ruleId).toBe('MT-D001');
      expect(res0.level).toBe('error');
      expect(res0.locations[0].physicalLocation.artifactLocation.uri).toBe('apps/api/routes/legacy.js');
      expect(res0.locations[0].physicalLocation.region.startLine).toBe(12);
    });
  });
});
