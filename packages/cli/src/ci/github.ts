import type { ApiModelDiff, DiffRiskFlag, Report } from '@mantis/core';

export const MANTIS_REPORT_MARKER = '<!-- mantis-report -->';

/**
 * Generates SARIF v2.1.0 JSON format for GitHub Code Scanning upload.
 */
export function formatSarifReport(diff: ApiModelDiff, rootPrefix?: string): Record<string, unknown> {
  const rulesMap = new Map<string, { id: string; name: string; shortDescription: { text: string }; defaultConfiguration: { level: string } }>();

  for (const flag of diff.riskFlags) {
    if (!rulesMap.has(flag.code)) {
      rulesMap.set(flag.code, {
        id: flag.code,
        name: flag.code,
        shortDescription: {
          text: flag.message,
        },
        defaultConfiguration: {
          level: flag.severity === 'error' ? 'error' : 'warning',
        },
      });
    }
  }

  const results = diff.riskFlags.map((flag) => {
    const filePath = flag.source?.file
      ? (rootPrefix ? `${rootPrefix.replace(/\/$/, '')}/${flag.source.file.replace(/^\//, '')}` : flag.source.file)
      : 'unknown';
    const startLine = flag.source?.line && flag.source.line > 0 ? flag.source.line : 1;

    return {
      ruleId: flag.code,
      level: flag.severity === 'error' ? 'error' : 'warning',
      message: {
        text: `[${flag.code}] ${flag.method} ${flag.path}: ${flag.message}`,
      },
      locations: [
        {
          physicalLocation: {
            artifactLocation: {
              uri: filePath,
              uriBaseId: '%SRCROOT%',
            },
            region: {
              startLine,
              startColumn: 1,
            },
          },
        },
      ],
    };
  });

  return {
    $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'Mantis',
            informationUri: 'https://github.com/amankoli09/Mantis',
            rules: Array.from(rulesMap.values()),
          },
        },
        results,
      },
    ],
  };
}

/**
 * Escapes characters for GitHub Actions workflow command properties (file, line, title).
 * According to GitHub Actions command specification:
 * - % -> %25
 * - \r -> %0D
 * - \n -> %0A
 * - : -> %3A
 * - , -> %2C
 */
export function escapeWorkflowProperty(value: string): string {
  return value
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A')
    .replace(/:/g, '%3A')
    .replace(/,/g, '%2C');
}

/**
 * Escapes characters for GitHub Actions workflow command message body.
 * - % -> %25
 * - \r -> %0D
 * - \n -> %0A
 */
export function escapeWorkflowData(value: string): string {
  return value
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A');
}

export interface FormatAnnotationsOptions {
  cap?: number;
  rootPrefix?: string;
}

export interface AnnotationFormattingResult {
  commands: string[];
  annotatedCount: number;
  suppressedCount: number;
}

/**
 * Formats DiffRiskFlags into GitHub Actions workflow command annotations (::warning / ::error).
 *
 * Rules:
 * - Only flags with valid source provenance (file + line > 0) are emitted as inline annotations.
 * - Enforces annotation cap (default: 10 per step).
 * - Appends a notice when extra risk annotations are suppressed by the cap.
 * - Escapes properties and messages so untrusted text cannot inject arbitrary workflow commands.
 */
export function formatWorkflowAnnotations(
  riskFlags: DiffRiskFlag[],
  options: FormatAnnotationsOptions = {}
): AnnotationFormattingResult {
  const cap = typeof options.cap === 'number' && options.cap >= 0 ? options.cap : 10;
  const commands: string[] = [];

  const eligibleFlags = riskFlags.filter(
    (flag) => flag.source && flag.source.file && typeof flag.source.line === 'number' && flag.source.line > 0
  );

  const toAnnotate = eligibleFlags.slice(0, cap);
  const suppressedCount = eligibleFlags.length - toAnnotate.length;

  for (const flag of toAnnotate) {
    const level = flag.severity === 'error' ? 'error' : 'warning';
    const filePath = options.rootPrefix
      ? `${options.rootPrefix.replace(/\/$/, '')}/${flag.source!.file.replace(/^\//, '')}`
      : flag.source!.file;

    const escapedFile = escapeWorkflowProperty(filePath);
    const escapedLine = escapeWorkflowProperty(String(flag.source!.line));
    const escapedTitle = escapeWorkflowProperty(`[${flag.code}] ${flag.method} ${flag.path}`);
    const escapedMessage = escapeWorkflowData(flag.message);

    commands.push(
      `::${level} file=${escapedFile},line=${escapedLine},title=${escapedTitle}::${escapedMessage}`
    );
  }

  if (suppressedCount > 0) {
    const noticeMsg = escapeWorkflowData(
      `+${suppressedCount} additional Mantis risk flag(s) suppressed by step annotation cap (${cap}). View full details in PR comment or Job Summary.`
    );
    commands.push(`::notice title=Mantis%20Annotations%20Capped::${noticeMsg}`);
  }

  return {
    commands,
    annotatedCount: toAnnotate.length,
    suppressedCount,
  };
}

export interface FormatPrCommentOptions {
  baseRef: string;
  headRef: string;
  report?: Report;
}

/**
 * Formats ApiModelDiff into the canonical PR Markdown comment containing the hidden marker.
 */
export function formatPrCommentMarkdown(
  diff: ApiModelDiff,
  options: FormatPrCommentOptions
): string {
  const lines: string[] = [];

  // 1. Hidden marker (required for in-place comment updates)
  lines.push(MANTIS_REPORT_MARKER);
  lines.push('');

  // 2. Header
  lines.push('## 🛡️ Mantis API Surface & Contract Report');
  lines.push('');
  lines.push(
    `Comparing **\`${options.baseRef}\`** (base) ➔ **\`${options.headRef}\`** (head)`
  );
  lines.push('');

  // 3. Summary table
  lines.push('### 📊 Summary');
  lines.push('');
  lines.push('| Metric | Count |');
  lines.push('| :--- | :--- |');
  lines.push(`| Base Endpoints | ${diff.summary.totalBase} |`);
  lines.push(`| Head Endpoints | ${diff.summary.totalHead} |`);
  lines.push(`| Added Endpoints | ${diff.summary.added} |`);
  lines.push(`| Removed Endpoints | ${diff.summary.removed} |`);
  lines.push(`| Modified Endpoints | ${diff.summary.modified} |`);
  lines.push(`| 💥 Breaking Changes | ${diff.summary.breaking} |`);
  lines.push(`| 🔒 Security Risks | ${diff.summary.security} |`);
  lines.push(`| ⚠️ Reliability Risks | ${diff.summary.reliability} |`);
  lines.push('');

  // 4. Risk Flags section
  if (diff.riskFlags.length > 0) {
    lines.push('### ⚠️ Risk Flags');
    lines.push('');
    lines.push('| Code | Severity | Category | Endpoint | Location | Issue |');
    lines.push('| :--- | :--- | :--- | :--- | :--- | :--- |');
    for (const flag of diff.riskFlags) {
      const location = flag.source ? `\`${flag.source.file}:${flag.source.line}\`` : '—';
      lines.push(
        `| \`${flag.code}\` | **${flag.severity.toUpperCase()}** | ${flag.category} | \`${flag.method} ${flag.path}\` | ${location} | ${flag.message} |`
      );
    }
    lines.push('');
  } else {
    lines.push('✅ **No breaking changes, security regressions, or reliability risks detected.**');
    lines.push('');
  }

  // 5. Endpoint Changes table
  const hasChanges =
    diff.addedEndpoints.length > 0 ||
    diff.removedEndpoints.length > 0 ||
    diff.modifiedEndpoints.length > 0;

  if (hasChanges) {
    lines.push('### 🔄 Endpoint Changes');
    lines.push('');
    lines.push('| Status | Method | Path | Changes |');
    lines.push('| :--- | :--- | :--- | :--- |');

    for (const ep of diff.addedEndpoints) {
      lines.push(`| 🟢 Added | \`${ep.method}\` | \`${ep.path}\` | New endpoint |`);
    }

    for (const ep of diff.removedEndpoints) {
      lines.push(
        `| 🔴 Removed | \`${ep.method}\` | \`${ep.path}\` | Removed route (breaks existing clients) |`
      );
    }

    for (const ep of diff.modifiedEndpoints) {
      const changeParts: string[] = [];
      if (ep.changes?.auth) {
        changeParts.push(`Auth: \`${ep.changes.auth.from}\` ➔ \`${ep.changes.auth.to}\``);
      }
      if (ep.changes?.effect) {
        changeParts.push(`Effect: \`${ep.changes.effect.from}\` ➔ \`${ep.changes.effect.to}\``);
      }
      if (ep.changes?.confidence) {
        changeParts.push(
          `Confidence: \`${ep.changes.confidence.from}\` ➔ \`${ep.changes.confidence.to}\``
        );
      }
      if (ep.changes?.parameters && ep.changes.parameters.length > 0) {
        for (const p of ep.changes.parameters) {
          if (p.kind === 'added') {
            changeParts.push(
              `Param added: ${p.in} \`${p.name}\` (required: ${p.requiredChange?.to ?? 'unknown'})`
            );
          } else if (p.kind === 'removed') {
            changeParts.push(`Param removed: ${p.in} \`${p.name}\``);
          } else if (p.kind === 'modified') {
            const reqDesc = p.requiredChange
              ? `required: ${p.requiredChange.from} ➔ ${p.requiredChange.to}`
              : '';
            const typeDesc = p.typeChange
              ? `type: ${p.typeChange.from ?? 'unknown'} ➔ ${p.typeChange.to ?? 'unknown'}`
              : '';
            const details = [reqDesc, typeDesc].filter(Boolean).join(', ');
            changeParts.push(`Param modified: ${p.in} \`${p.name}\` (${details})`);
          }
        }
      }

      lines.push(
        `| 🟡 Modified | \`${ep.method}\` | \`${ep.path}\` | ${changeParts.join('; ') || 'Metadata change'} |`
      );
    }
    lines.push('');
  }

  // 6. Optional runtime test report findings
  if (options.report) {
    lines.push('### 🧪 Runtime Test Execution');
    lines.push('');
    lines.push(
      `Total: ${options.report.summary.total} | Passed: ${options.report.summary.passed} | Failed: ${options.report.summary.failed} | Skipped: ${options.report.summary.skipped}`
    );
    lines.push('');
    if (options.report.findings && options.report.findings.length > 0) {
      lines.push('#### Findings:');
      for (const f of options.report.findings) {
        lines.push(
          `- **[${f.ruleId}]** \`${f.endpointId}\` (${f.severity.toUpperCase()}): ${f.message} at \`${f.source.file}:${f.source.line}\``
        );
      }
      lines.push('');
    }
  }

  // 7. Footer
  lines.push('---');
  lines.push('*Report generated by [Mantis API Scanner](https://github.com/amankoli09/Mantis)*');

  return lines.join('\n');
}

export interface GitHubCommentApi {
  listComments(issueNumber: number): Promise<Array<{ id: number; body: string }>>;
  createComment(issueNumber: number, body: string): Promise<{ id: number }>;
  updateComment(commentId: number, body: string): Promise<void>;
}

export interface PostOrUpdateReportCommentOptions {
  api: GitHubCommentApi;
  issueNumber: number;
  body: string;
  isFork?: boolean;
  onSummaryFallback?: (summary: string) => Promise<void> | void;
}

/**
 * Handles PR comment lifecycle:
 * - If isFork is true: Skips comment write API calls entirely and falls back to job summary.
 * - Searches for comment with `<!-- mantis-report -->`.
 * - If exists: Updates it in-place (PATCH).
 * - If absent: Creates new comment (POST).
 * - If API throws a 403 or write error: Safely falls back to job summary without failing the workflow.
 */
export async function postOrUpdateReportComment(
  options: PostOrUpdateReportCommentOptions
): Promise<{ action: 'created' | 'updated' | 'fallback-fork' | 'fallback-error'; commentId?: number }> {
  // Explicit fork check: skip write API calls entirely to respect read-only tokens
  if (options.isFork) {
    if (options.onSummaryFallback) {
      await options.onSummaryFallback(options.body);
    }
    return { action: 'fallback-fork' };
  }

  try {
    const comments = await options.api.listComments(options.issueNumber);
    const existing = comments.find((c) => c.body.includes(MANTIS_REPORT_MARKER));

    if (existing) {
      await options.api.updateComment(existing.id, options.body);
      return { action: 'updated', commentId: existing.id };
    } else {
      const created = await options.api.createComment(options.issueNumber, options.body);
      return { action: 'created', commentId: created.id };
    }
  } catch {
    // Write failed (e.g. read-only token or 403): gracefully fall back to job summary
    if (options.onSummaryFallback) {
      await options.onSummaryFallback(options.body);
    }
    return { action: 'fallback-error' };
  }
}
