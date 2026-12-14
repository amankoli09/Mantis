import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import { actionReportCommand } from '../src/commands/action-report.js';
import * as actionReporterModule from '../src/ci/action-reporter.js';
import { MANTIS_REPORT_MARKER } from '../src/ci/github.js';
import type { GitHubCommentApi } from '../src/ci/github.js';
import type { ApiModelDiff } from '@mantis/core';

describe('actionReportCommand Integration Sandbox', () => {
  let tempDir: string;
  let existingComments: Array<{ id: number; body: string }> = [];
  let updateCommentSpy: ReturnType<typeof vi.fn<GitHubCommentApi['updateComment']>>;
  let createCommentSpy: ReturnType<typeof vi.fn<GitHubCommentApi['createComment']>>;
  let listCommentsSpy: ReturnType<typeof vi.fn<GitHubCommentApi['listComments']>>;

  const sampleDiff: ApiModelDiff = {
    kind: 'api-model',
    summary: {
      totalBase: 1,
      totalHead: 1,
      added: 0,
      removed: 0,
      modified: 1,
      breaking: 0,
      security: 1,
      reliability: 0,
    },
    addedEndpoints: [],
    removedEndpoints: [],
    modifiedEndpoints: [
      {
        id: 'POST /api/v1/auth',
        method: 'POST',
        path: '/api/v1/auth',
        status: 'modified',
        riskFlags: [
          {
            code: 'MT-D003',
            category: 'security',
            severity: 'error',
            endpointId: 'POST /api/v1/auth',
            method: 'POST',
            path: '/api/v1/auth',
            message: 'Authentication check removed',
            source: { file: 'src/routes/auth.js', line: 15 },
          },
        ],
      },
    ],
    riskFlags: [
      {
        code: 'MT-D003',
        category: 'security',
        severity: 'error',
        endpointId: 'POST /api/v1/auth',
        method: 'POST',
        path: '/api/v1/auth',
        message: 'Authentication check removed',
        source: { file: 'src/routes/auth.js', line: 15 },
      },
    ],
    addedDiagnostics: [],
    resolvedDiagnostics: [],
  };

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-action-report-test-'));
    existingComments = [];

    listCommentsSpy = vi.fn().mockImplementation(async () => [...existingComments]);
    createCommentSpy = vi.fn().mockImplementation(async (_issue: number, body: string) => {
      const newComment = { id: 701, body };
      existingComments.push(newComment);
      return { id: 701 };
    });
    updateCommentSpy = vi.fn().mockImplementation(async (commentId: number, body: string) => {
      const found = existingComments.find((c) => c.id === commentId);
      if (found) {
        found.body = body;
      }
    });

    vi.spyOn(actionReporterModule, 'reportToGitHub').mockImplementation(async (options, writeToSummary) => {
      const { formatWorkflowAnnotations, formatPrCommentMarkdown, postOrUpdateReportComment } = await import('../src/ci/github.js');

      let annotationsEmitted = 0;
      if (options.enableAnnotations !== false) {
        const annotResult = formatWorkflowAnnotations(options.diff.riskFlags, {
          cap: options.annotationCap ?? 10,
          rootPrefix: options.rootPrefix,
        });
        for (const cmd of annotResult.commands) {
          console.log(cmd);
        }
        annotationsEmitted = annotResult.annotatedCount;
      }

      const markdownBody = formatPrCommentMarkdown(options.diff, {
        baseRef: options.baseRef,
        headRef: options.headRef,
        report: options.report,
      });

      if (writeToSummary) {
        await writeToSummary(markdownBody);
      }

      let commentAction: 'created' | 'updated' | 'fallback-fork' | 'fallback-error' | 'skipped' = 'skipped';
      if (options.enableComment !== false && options.issueNumber && options.repository) {
        if (options.isFork) {
          commentAction = 'fallback-fork';
        } else if (options.githubToken) {
          const mockClient = {
            listComments: listCommentsSpy,
            createComment: createCommentSpy,
            updateComment: updateCommentSpy,
          };
          const res = await postOrUpdateReportComment({
            api: mockClient,
            issueNumber: options.issueNumber,
            body: markdownBody,
            isFork: false,
            onSummaryFallback: async (text) => {
              if (writeToSummary) {
                await writeToSummary(text);
              }
            },
          });
          commentAction = res.action;
        }
      }

      return { annotationsEmitted, commentAction };
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('creates a new PR comment when none exists and writes to GITHUB_STEP_SUMMARY', async () => {
    const diffFile = path.join(tempDir, 'diff.json');
    const summaryFile = path.join(tempDir, 'summary.md');
    await fs.writeFile(diffFile, JSON.stringify(sampleDiff), 'utf-8');

    const exitCode = await actionReportCommand({
      diff: diffFile,
      baseRef: 'main',
      headRef: 'PR #10',
      repository: 'test-org/test-repo',
      issueNumber: 10,
      githubToken: 'ghp_mock_token_123',
      stepSummary: summaryFile,
    });

    expect(exitCode).toBe(0);

    // Verify comment created
    expect(createCommentSpy).toHaveBeenCalledWith(10, expect.stringContaining(MANTIS_REPORT_MARKER));
    expect(updateCommentSpy).not.toHaveBeenCalled();
    expect(existingComments).toHaveLength(1);
    expect(existingComments[0].body).toContain('MT-D003');

    // Verify summary file written
    const summaryContent = await fs.readFile(summaryFile, 'utf-8');
    expect(summaryContent).toContain(MANTIS_REPORT_MARKER);
    expect(summaryContent).toContain('Comparing **`main`** (base) ➔ **`PR #10`** (head)');
  });

  it('updates comment in-place on a second push without creating duplicates', async () => {
    const diffFile = path.join(tempDir, 'diff.json');
    const summaryFile = path.join(tempDir, 'summary.md');
    await fs.writeFile(diffFile, JSON.stringify(sampleDiff), 'utf-8');

    // Seed existing comment from push 1
    existingComments.push({
      id: 701,
      body: `Initial content\n${MANTIS_REPORT_MARKER}\nOld metrics`,
    });

    const exitCode = await actionReportCommand({
      diff: diffFile,
      baseRef: 'main',
      headRef: 'PR #10',
      repository: 'test-org/test-repo',
      issueNumber: 10,
      githubToken: 'ghp_mock_token_123',
      stepSummary: summaryFile,
    });

    expect(exitCode).toBe(0);

    // Still only 1 comment (no duplicates created!)
    expect(updateCommentSpy).toHaveBeenCalledWith(701, expect.stringContaining(MANTIS_REPORT_MARKER));
    expect(createCommentSpy).not.toHaveBeenCalled();
    expect(existingComments).toHaveLength(1);
    expect(existingComments[0].body).toContain('Authentication check removed');
  });

  it('falls back to summary without comment API calls when isFork is true', async () => {
    const diffFile = path.join(tempDir, 'diff.json');
    const summaryFile = path.join(tempDir, 'summary.md');
    await fs.writeFile(diffFile, JSON.stringify(sampleDiff), 'utf-8');

    const exitCode = await actionReportCommand({
      diff: diffFile,
      baseRef: 'main',
      headRef: 'PR #10',
      repository: 'test-org/test-repo',
      issueNumber: 10,
      githubToken: 'ghp_mock_token_123',
      stepSummary: summaryFile,
      isFork: true,
    });

    expect(exitCode).toBe(0);

    // No GitHub API requests made
    expect(listCommentsSpy).not.toHaveBeenCalled();
    expect(createCommentSpy).not.toHaveBeenCalled();
    expect(updateCommentSpy).not.toHaveBeenCalled();
    expect(existingComments).toHaveLength(0);

    // Summary written correctly
    const summaryContent = await fs.readFile(summaryFile, 'utf-8');
    expect(summaryContent).toContain(MANTIS_REPORT_MARKER);
    expect(summaryContent).toContain('POST /api/v1/auth');
  });

  it('outputs SARIF file with source locations when --sarif is provided', async () => {
    const diffFile = path.join(tempDir, 'diff.json');
    const sarifFile = path.join(tempDir, 'results.sarif');
    await fs.writeFile(diffFile, JSON.stringify(sampleDiff), 'utf-8');

    const exitCode = await actionReportCommand({
      diff: diffFile,
      baseRef: 'main',
      headRef: 'PR #10',
      sarif: sarifFile,
      rootPrefix: 'apps/backend',
      comment: false,
      annotations: false,
    });

    expect(exitCode).toBe(0);

    const rawSarif = await fs.readFile(sarifFile, 'utf-8');
    const sarif = JSON.parse(rawSarif);
    expect(sarif.version).toBe('2.1.0');
    expect(sarif.runs[0].results[0].ruleId).toBe('MT-D003');
    expect(sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri).toBe(
      'apps/backend/src/routes/auth.js'
    );
  });
});
