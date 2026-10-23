import type { SpecCheckResult } from './types.js';

export function formatSpecCheckJson(result: SpecCheckResult): string {
  return JSON.stringify(result, null, 2);
}

export function formatSpecCheckTerminal(
  result: SpecCheckResult,
  specPath: string = 'openapi.yaml'
): string {
  const lines: string[] = [];

  lines.push('──────────────────────────────────────────────────────────────────────────────');
  lines.push(` Mantis Spec Check: ${specPath}`);
  lines.push('──────────────────────────────────────────────────────────────────────────────');
  lines.push('');

  const { summary, findings, uncertainEndpoints } = result;

  lines.push('Summary:');
  lines.push(`  Matched Endpoints:    ${summary.matchedEndpoints}`);
  lines.push(`  Discrepancies Found:  ${summary.totalFindings}`);
  lines.push(`  Uncertain Routes:     ${summary.uncertainEndpointsCount}`);
  lines.push('');

  if (Object.keys(summary.byRule).length > 0) {
    lines.push('Findings by Category:');
    for (const [rule, count] of Object.entries(summary.byRule).sort()) {
      lines.push(`  ${rule.padEnd(10)} ${count}`);
    }
    lines.push('');
  }

  if (findings.length === 0) {
    lines.push('✓ Clean: No discrepancies found between OpenAPI spec and codebase.');
  } else {
    lines.push('Discrepancies:');
    for (let i = 0; i < findings.length; i++) {
      const f = findings[i]!;
      const tag = f.severity.toUpperCase().padEnd(7);
      lines.push(`  ${i + 1}. [${f.ruleId}] ${tag} ${f.endpointId}`);
      lines.push(`     ${f.message}`);
      lines.push(`     Source: ${f.source.file}:${f.source.line}`);
      if (f.evidence.response.bodySnippet) {
        lines.push(`     Evidence: ${f.evidence.response.bodySnippet}`);
      }
      lines.push('');
    }
  }

  if (uncertainEndpoints.length > 0) {
    lines.push('Uncertain Endpoints in Code (Excluded from missing/stale checks):');
    for (const u of uncertainEndpoints) {
      const col = u.provenance?.column ? `:${u.provenance.column}` : '';
      const src = u.provenance ? ` (${u.provenance.filePath}:${u.provenance.line}${col})` : '';
      lines.push(`  • ${u.method} ${u.path}${src} [Reason: ${u.confidenceReason ?? 'unknown'}]`);
    }
    lines.push('');
  }

  lines.push('──────────────────────────────────────────────────────────────────────────────');
  return lines.join('\n');
}

export function formatSpecCheckMarkdown(
  result: SpecCheckResult,
  specPath: string = 'openapi.yaml'
): string {
  const lines: string[] = [];

  lines.push(`# Mantis OpenAPI Spec Check Report`);
  lines.push('');
  lines.push(`**Specification:** \`${specPath}\``);
  lines.push('');
  lines.push(`| Metric | Value |`);
  lines.push(`| :--- | :--- |`);
  lines.push(`| Matched Endpoints | ${result.summary.matchedEndpoints} |`);
  lines.push(`| Total Discrepancies | ${result.summary.totalFindings} |`);
  lines.push(`| Uncertain Endpoints (Code) | ${result.summary.uncertainEndpointsCount} |`);
  lines.push('');

  if (Object.keys(result.summary.byRule).length > 0) {
    lines.push('### Discrepancies by Rule');
    lines.push('');
    lines.push('| Rule | Count | Description |');
    lines.push('| :--- | :---: | :--- |');
    const ruleDescriptions: Record<string, string> = {
      'MT-S001': 'Endpoint in code but not in OpenAPI spec (undocumented)',
      'MT-S002': 'Endpoint in spec but not in code (stale / dead)',
      'MT-S003': 'Method mismatch on matching path',
      'MT-S004': 'Parameter required by spec is never read in code',
      'MT-S005': 'Parameter read in code is not listed in spec',
      'MT-S006': 'Spec says secured, but code has no auth evidence',
    };
    for (const [r, cnt] of Object.entries(result.summary.byRule).sort()) {
      lines.push(`| \`${r}\` | ${cnt} | ${ruleDescriptions[r] ?? 'Discrepancy'} |`);
    }
    lines.push('');
  }

  if (result.findings.length === 0) {
    lines.push('> [!NOTE]\n> No discrepancies found between OpenAPI spec and codebase.');
  } else {
    lines.push('### Detailed Findings');
    lines.push('');
    for (let i = 0; i < result.findings.length; i++) {
      const f = result.findings[i]!;
      lines.push(`#### ${i + 1}. [${f.ruleId}] \`${f.endpointId}\``);
      lines.push(`- **Severity:** \`${f.severity}\``);
      lines.push(`- **Message:** ${f.message}`);
      lines.push(`- **Source:** [\`${f.source.file}:${f.source.line}\`](file://${f.source.file}#L${f.source.line})`);
      if (f.evidence.response.bodySnippet) {
        lines.push(`- **Evidence:** ${f.evidence.response.bodySnippet}`);
      }
      lines.push('');
    }
  }

  if (result.uncertainEndpoints.length > 0) {
    lines.push('### Uncertain Routes');
    lines.push('');
    lines.push('The following routes contain dynamic expressions and were excluded from missing checks:');
    lines.push('');
    for (const u of result.uncertainEndpoints) {
      lines.push(`- \`${u.method} ${u.path}\` (${u.confidenceReason ?? 'dynamic expression'})`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
