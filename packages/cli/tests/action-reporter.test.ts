import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ApiModelDiff } from '@mantis/core';
import { reportToGitHub } from '../src/ci/action-reporter.js';

describe('reportToGitHub (Action Reporter Orchestration)', () => {
  const sampleDiff: ApiModelDiff = {
    kind: 'api-model',
    summary: {
      totalBase: 2,
      totalHead: 2,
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
        id: 'GET /api/v1/users',
        method: 'GET',
        path: '/api/v1/users',
        status: 'modified',
        riskFlags: [
          {
            code: 'MT-D003',
            category: 'security',
            severity: 'error',
            endpointId: 'GET /api/v1/users',
            method: 'GET',
            path: '/api/v1/users',
            message: 'Authentication relaxed on GET /api/v1/users',
            source: { file: 'routes/users.js', line: 42 },
          },
        ],
      },
    ],
    riskFlags: [
      {
        code: 'MT-D003',
        category: 'security',
        severity: 'error',
        endpointId: 'GET /api/v1/users',
        method: 'GET',
        path: '/api/v1/users',
        message: 'Authentication relaxed on GET /api/v1/users',
        source: { file: 'routes/users.js', line: 42 },
      },
    ],
    addedDiagnostics: [],
    resolvedDiagnostics: [],
  };

  let stdoutChunks: string[] = [];

  beforeEach(() => {
    stdoutChunks = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => {
      stdoutChunks.push(args.map(String).join(' '));
    });
  });

  it('emits workflow command annotations to stdout and writes markdown to summary', async () => {
    const summaryWriter = vi.fn();

    const result = await reportToGitHub(
      {
        diff: sampleDiff,
        baseRef: 'main',
        headRef: 'feat/test',
        enableAnnotations: true,
      },
      summaryWriter
    );

    expect(result.annotationsEmitted).toBe(1);
    expect(stdoutChunks[0]).toBe(
      '::error file=routes/users.js,line=42,title=[MT-D003] GET /api/v1/users::Authentication relaxed on GET /api/v1/users'
    );
    expect(summaryWriter).toHaveBeenCalledWith(
      expect.stringContaining('<!-- mantis-report -->')
    );
  });

  it('skips comment creation and falls back cleanly when isFork is true', async () => {
    const summaryWriter = vi.fn();

    const result = await reportToGitHub(
      {
        diff: sampleDiff,
        baseRef: 'main',
        headRef: 'feat/test',
        isFork: true,
        issueNumber: 123,
        repository: 'owner/repo',
        githubToken: 'ghp_dummy',
      },
      summaryWriter
    );

    expect(result.commentAction).toBe('fallback-fork');
    expect(summaryWriter).toHaveBeenCalledWith(
      expect.stringContaining('## 🛡️ Mantis API Surface & Contract Report')
    );
  });

  it('can disable annotations via enableAnnotations: false', async () => {
    const summaryWriter = vi.fn();

    const result = await reportToGitHub(
      {
        diff: sampleDiff,
        baseRef: 'main',
        headRef: 'feat/test',
        enableAnnotations: false,
      },
      summaryWriter
    );

    expect(result.annotationsEmitted).toBe(0);
    expect(stdoutChunks).toHaveLength(0);
  });

  it('never leaks the githubToken sentinel in stdout or summary output', async () => {
    const sentinelToken = 'ghp_VERY_SECRET_TOKEN_XYZ_987654321';
    let summaryContent = '';

    await reportToGitHub(
      {
        diff: sampleDiff,
        baseRef: 'main',
        headRef: 'feat/test',
        githubToken: sentinelToken,
        isFork: true,
      },
      (text) => {
        summaryContent = text;
      }
    );

    const loggedText = stdoutChunks.join('\n');
    expect(loggedText).not.toContain(sentinelToken);
    expect(summaryContent).not.toContain(sentinelToken);
  });
});
