import type { AuditReport, AuditedEndpoint } from './types.js';

export interface FormatOptions {
  noColor?: boolean;
  baseDir?: string;
}

/**
 * Formats an AuditReport as machine-readable JSON with deterministic sorted output.
 */
export function formatAuditJson(report: AuditReport): string {
  return JSON.stringify(report, null, 2);
}

/**
 * Formats an AuditReport as clean GitHub-flavored Markdown.
 * Strict wording: always "no evidence found", never "has no auth" or "unprotected".
 */
export function formatAuditMarkdown(report: AuditReport): string {
  const lines: string[] = [];

  lines.push('# Mantis API Auth and Exposure Audit Report');
  lines.push('');
  lines.push('Static analysis audit of API endpoints and middleware authentication chains.');
  lines.push('');

  // Summary Table
  lines.push('## Summary');
  lines.push('');
  lines.push('| Metric | Count |');
  lines.push('| :--- | :---: |');
  lines.push(`| Total Endpoints | ${report.summary.total} |`);
  lines.push(`| Endpoints with auth evidence | ${report.summary.withAuthEvidence} |`);
  lines.push(`| Endpoints with no auth evidence found | ${report.summary.noAuthEvidenceFound} |`);
  lines.push(`| ↳ Review first (mutating — no evidence found) | ${report.summary.reviewFirst} |`);
  lines.push(`| ↳ Intended-public (configured with reason) | ${report.summary.intendedPublic} |`);
  lines.push(`| ↳ Other endpoints (no evidence found) | ${report.summary.otherNoEvidence} |`);
  lines.push('');

  // Helper for formatting endpoint item in Markdown
  function formatEndpointMd(ep: AuditedEndpoint): string {
    const loc = `${ep.provenance.filePath}:${ep.provenance.line}`;
    let res = `- **\`${ep.id}\`** (\`${ep.effect}\`) — [${loc}](file://${ep.provenance.filePath}#L${ep.provenance.line}) — ${ep.status}`;
    if (ep.authType && ep.authEvidence) {
      res += ` (type: \`${ep.authType}\`, evidence: [${ep.authEvidence.filePath}:${ep.authEvidence.line}](file://${ep.authEvidence.filePath}#L${ep.authEvidence.line}))`;
    }
    if (ep.publicReason) {
      res += `\n  - *Reason*: ${ep.publicReason}`;
    }
    if (ep.pitfallDetails) {
      res += `\n  - ⚠️ *Ordering pitfall*: ${ep.pitfallDetails}`;
    }
    return res;
  }

  // 1. Review First Section
  lines.push('## 🚨 Review First (Mutating Endpoints — No Evidence Found)');
  lines.push('');
  if (report.reviewFirst.length === 0) {
    lines.push('✓ No mutating endpoints with no auth evidence found.');
  } else {
    lines.push('The following mutating (write/destructive) endpoints have **no auth evidence found** and require priority review before release:');
    lines.push('');
    for (const ep of report.reviewFirst) {
      lines.push(formatEndpointMd(ep));
    }
  }
  lines.push('');

  // 2. Intended-Public Section
  lines.push('## 📋 Intended-Public Endpoints (Documented in Configuration)');
  lines.push('');
  if (report.intendedPublic.length === 0) {
    lines.push('No intended-public endpoints configured.');
  } else {
    lines.push('The following endpoints have no auth evidence found, but are explicitly marked as intended-public with a documented reason:');
    lines.push('');
    for (const ep of report.intendedPublic) {
      lines.push(formatEndpointMd(ep));
    }
  }
  lines.push('');

  // 3. Other No Evidence Section
  lines.push('## ⚠️ Other Endpoints (No Evidence Found)');
  lines.push('');
  if (report.noAuthEvidence.length === 0) {
    lines.push('✓ All other endpoints have positive auth evidence.');
  } else {
    lines.push('The following read-only endpoints have **no auth evidence found**:');
    lines.push('');
    for (const ep of report.noAuthEvidence) {
      lines.push(formatEndpointMd(ep));
    }
  }
  lines.push('');

  // 4. Endpoints With Auth Evidence Section
  lines.push('## 🛡️ Endpoints With Auth Evidence');
  lines.push('');
  if (report.withAuthEvidence.length === 0) {
    lines.push('No endpoints with positive auth evidence found.');
  } else {
    lines.push('The following endpoints have confirmed authentication middleware evidence:');
    lines.push('');
    for (const ep of report.withAuthEvidence) {
      lines.push(formatEndpointMd(ep));
    }
  }
  lines.push('');

  return lines.join('\n');
}

/**
 * Formats an AuditReport for human-readable terminal display.
 * Strict wording: always "no evidence found", never "has no auth" or "unprotected".
 */
export function formatAuditTerminal(report: AuditReport, options?: FormatOptions): string {
  const useColor = !options?.noColor;
  const c = {
    bold: (s: string) => (useColor ? `\x1b[1m${s}\x1b[22m` : s),
    dim: (s: string) => (useColor ? `\x1b[2m${s}\x1b[22m` : s),
    red: (s: string) => (useColor ? `\x1b[31m${s}\x1b[39m` : s),
    green: (s: string) => (useColor ? `\x1b[32m${s}\x1b[39m` : s),
    yellow: (s: string) => (useColor ? `\x1b[33m${s}\x1b[39m` : s),
    cyan: (s: string) => (useColor ? `\x1b[36m${s}\x1b[39m` : s),
    magenta: (s: string) => (useColor ? `\x1b[35m${s}\x1b[39m` : s),
  };

  const lines: string[] = [];

  lines.push(c.bold('Mantis API Auth & Exposure Audit'));
  lines.push(c.dim('Static analysis of route declarations and middleware auth chains (zero requests sent)'));
  lines.push('');

  // Summary box
  lines.push(c.bold('Summary:'));
  lines.push(`  Total endpoints:                       ${c.bold(String(report.summary.total))}`);
  lines.push(`  Endpoints with auth evidence:          ${c.green(String(report.summary.withAuthEvidence))}`);
  lines.push(`  Endpoints with no auth evidence found: ${c.yellow(String(report.summary.noAuthEvidenceFound))}`);
  if (report.summary.reviewFirst > 0) {
    lines.push(`    ↳ ${c.red('Review first (mutating — no evidence found):')} ${c.red(c.bold(String(report.summary.reviewFirst)))}`);
  } else {
    lines.push(`    ↳ Review first (mutating — no evidence found): 0`);
  }
  lines.push(`    ↳ Intended-public (configured with reason):  ${report.summary.intendedPublic}`);
  lines.push(`    ↳ Other endpoints (no evidence found):       ${report.summary.otherNoEvidence}`);
  lines.push('');

  function formatTerminalEndpoint(ep: AuditedEndpoint): string[] {
    const epLines: string[] = [];
    const loc = `${ep.provenance.filePath}:${ep.provenance.line}`;
    const effectStr = c.dim(`[${ep.effect}]`);

    if (ep.classification === 'review-first') {
      epLines.push(`  ${c.red('●')} ${c.bold(ep.id)} ${effectStr} — ${c.red(ep.status)} ${c.dim(`(${loc})`)}`);
    } else if (ep.classification === 'intended-public') {
      epLines.push(`  ${c.cyan('○')} ${c.bold(ep.id)} ${effectStr} — ${c.cyan(ep.status)} ${c.dim(`(${loc})`)}`);
    } else if (ep.classification === 'with-auth-evidence') {
      const authEvLoc = ep.authEvidence ? `${ep.authEvidence.filePath}:${ep.authEvidence.line}` : '';
      const authInfo = ep.authType ? `[${ep.authType}] (evidence: ${authEvLoc})` : '';
      epLines.push(`  ${c.green('✓')} ${c.bold(ep.id)} ${effectStr} — ${c.green(authInfo)} ${c.dim(`(${loc})`)}`);
    } else {
      epLines.push(`  ${c.yellow('○')} ${c.bold(ep.id)} ${effectStr} — ${c.yellow(ep.status)} ${c.dim(`(${loc})`)}`);
    }

    if (ep.publicReason) {
      epLines.push(`    ${c.dim('↳ Reason:')} ${c.cyan(ep.publicReason)}`);
    }
    if (ep.pitfallDetails) {
      epLines.push(`    ${c.yellow('↳ Ordering pitfall:')} ${ep.pitfallDetails}`);
    }

    return epLines;
  }

  // Section 1: Review First
  if (report.reviewFirst.length > 0) {
    lines.push(c.bold(c.red('🚨 Review First (Mutating Endpoints — No Evidence Found):')));
    for (const ep of report.reviewFirst) {
      lines.push(...formatTerminalEndpoint(ep));
    }
    lines.push('');
  }

  // Section 2: Intended-Public
  if (report.intendedPublic.length > 0) {
    lines.push(c.bold(c.cyan('📋 Intended-Public Endpoints (Documented in Configuration):')));
    for (const ep of report.intendedPublic) {
      lines.push(...formatTerminalEndpoint(ep));
    }
    lines.push('');
  }

  // Section 3: Other No Evidence Found
  if (report.noAuthEvidence.length > 0) {
    lines.push(c.bold(c.yellow('⚠️ Other Endpoints (No Evidence Found):')));
    for (const ep of report.noAuthEvidence) {
      lines.push(...formatTerminalEndpoint(ep));
    }
    lines.push('');
  }

  // Section 4: With Auth Evidence
  if (report.withAuthEvidence.length > 0) {
    lines.push(c.bold(c.green('🛡️ Endpoints With Auth Evidence:')));
    for (const ep of report.withAuthEvidence) {
      lines.push(...formatTerminalEndpoint(ep));
    }
    lines.push('');
  }

  return lines.join('\n');
}
