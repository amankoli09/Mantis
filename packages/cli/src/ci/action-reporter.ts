import https from 'node:https';
import http from 'node:http';
import type { ApiModelDiff, Report } from '@mantis/core';
import {
  formatWorkflowAnnotations,
  formatPrCommentMarkdown,
  postOrUpdateReportComment,
} from './github.js';

export interface GitHubActionReporterOptions {
  diff: ApiModelDiff;
  baseRef: string;
  headRef: string;
  report?: Report;
  enableComment?: boolean;
  enableAnnotations?: boolean;
  annotationCap?: number;
  rootPrefix?: string;
  githubToken?: string;
  repository?: string; // owner/repo e.g. "amankoli09/Mantis"
  issueNumber?: number; // PR number
  isFork?: boolean;
  stepSummaryFile?: string; // GITHUB_STEP_SUMMARY path
  apiUrl?: string; // default https://api.github.com
}

/**
 * Creates a minimal http/https GitHub client using standard node:http / node:https (zero external dependencies).
 */
export function createGitHubClient(token: string, repository: string, apiUrl = 'https://api.github.com') {
  const [owner, repo] = repository.split('/');
  const parsedUrl = new URL(apiUrl);
  const isHttps = parsedUrl.protocol === 'https:';
  const transport = isHttps ? https : http;

  function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    return new Promise((resolve, reject) => {
      const payload = body ? JSON.stringify(body) : undefined;
      const req = transport.request(
        {
          hostname: parsedUrl.hostname,
          port: parsedUrl.port || (isHttps ? 443 : 80),
          path,
          method,
          headers: {
            'User-Agent': 'Mantis-GitHub-Action',
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            ...(payload
              ? {
                  'Content-Type': 'application/json',
                  'Content-Length': Buffer.byteLength(payload),
                }
              : {}),
          },
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => {
            data += chunk;
          });
          res.on('end', () => {
            if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
              try {
                resolve(data ? JSON.parse(data) : ({} as T));
              } catch {
                resolve({} as T);
              }
            } else {
              reject(
                new Error(
                  `GitHub API error (${res.statusCode}): ${res.statusMessage || ''}`
                )
              );
            }
          });
        }
      );

      req.on('error', reject);
      if (payload) {
        req.write(payload);
      }
      req.end();
    });
  }

  return {
    async listComments(issueNumber: number): Promise<Array<{ id: number; body: string }>> {
      return request<Array<{ id: number; body: string }>>(
        'GET',
        `/repos/${owner}/${repo}/issues/${issueNumber}/comments?per_page=100`
      );
    },
    async createComment(issueNumber: number, body: string): Promise<{ id: number }> {
      return request<{ id: number }>(
        'POST',
        `/repos/${owner}/${repo}/issues/${issueNumber}/comments`,
        { body }
      );
    },
    async updateComment(commentId: number, body: string): Promise<void> {
      await request<void>(
        'PATCH',
        `/repos/${owner}/${repo}/issues/comments/${commentId}`,
        { body }
      );
    },
  };
}

/**
 * Runs the end-to-end GitHub reporting workflow:
 * 1. Emits workflow command annotations (if enabled).
 * 2. Formats markdown report.
 * 3. Writes report to GITHUB_STEP_SUMMARY.
 * 4. Posts or updates PR comment (if enabled and on PR).
 */
export async function reportToGitHub(
  options: GitHubActionReporterOptions,
  writeToSummary?: (text: string) => Promise<void> | void
): Promise<{
  annotationsEmitted: number;
  commentAction?: 'created' | 'updated' | 'fallback-fork' | 'fallback-error' | 'skipped';
}> {
  // 1. Workflow Annotations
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

  // 2. Generate Markdown Report
  const markdownBody = formatPrCommentMarkdown(options.diff, {
    baseRef: options.baseRef,
    headRef: options.headRef,
    report: options.report,
  });

  // 3. Write to Job Summary
  if (writeToSummary) {
    await writeToSummary(markdownBody);
  }

  // 4. Post or Update PR Comment
  let commentAction: 'created' | 'updated' | 'fallback-fork' | 'fallback-error' | 'skipped' = 'skipped';
  if (
    options.enableComment !== false &&
    options.issueNumber &&
    options.repository
  ) {
    if (options.isFork) {
      // Fork pull request: do not call comment APIs, already written to summary
      commentAction = 'fallback-fork';
    } else if (options.githubToken) {
      const client = createGitHubClient(
        options.githubToken,
        options.repository,
        options.apiUrl
      );
      const res = await postOrUpdateReportComment({
        api: client,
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

  return {
    annotationsEmitted,
    commentAction,
  };
}
