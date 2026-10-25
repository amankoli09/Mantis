import type { ApiModelDiff } from '@mantis/core';
import { getColors } from './color.js';

/**
 * Formats ApiModelDiff into an interactive colored terminal report.
 */
export function formatGitDiffTerminal(
  diff: ApiModelDiff,
  baseLabel: string,
  headLabel: string
): string {
  const c = getColors();
  const lines: string[] = [];

  lines.push(c.bold(`Mantis API Diff: ${baseLabel} ➔ ${headLabel}`));
  lines.push('─'.repeat(70));

  // Summary row
  const summary = diff.summary;
  const parts: string[] = [];
  if (summary.added > 0) parts.push(c.green(`+${summary.added} added`));
  if (summary.removed > 0) parts.push(c.red(`-${summary.removed} removed`));
  if (summary.modified > 0) parts.push(c.yellow(`~${summary.modified} modified`));
  if (parts.length === 0) parts.push(c.dim('0 endpoint changes'));

  lines.push(`Endpoints: ${parts.join(', ')}`);

  // Risk badges
  const riskParts: string[] = [];
  if (summary.breaking > 0) riskParts.push(c.red(`${summary.breaking} breaking`));
  if (summary.security > 0) riskParts.push(c.red(`${summary.security} security`));
  if (summary.reliability > 0) riskParts.push(c.yellow(`${summary.reliability} reliability`));
  if (riskParts.length > 0) {
    lines.push(`Risks:     ${riskParts.join(', ')}`);
  } else {
    lines.push(`Risks:     ${c.green('0 detected')}`);
  }

  // Endpoints list
  if (diff.addedEndpoints.length > 0) {
    lines.push('');
    lines.push(c.bold(c.green('Added Endpoints:')));
    for (const ep of diff.addedEndpoints) {
      lines.push(`  ${c.green('+')} ${c.bold(ep.method)} ${ep.path}`);
    }
  }

  if (diff.removedEndpoints.length > 0) {
    lines.push('');
    lines.push(c.bold(c.red('Removed Endpoints (Breaking):')));
    for (const ep of diff.removedEndpoints) {
      lines.push(`  ${c.red('-')} ${c.bold(ep.method)} ${ep.path} [MT-D001]`);
    }
  }

  if (diff.modifiedEndpoints.length > 0) {
    lines.push('');
    lines.push(c.bold(c.yellow('Modified Endpoints:')));
    for (const ep of diff.modifiedEndpoints) {
      lines.push(`  ${c.yellow('~')} ${c.bold(ep.method)} ${ep.path}`);
      if (ep.changes?.auth) {
        lines.push(
          `      auth: ${c.dim(ep.changes.auth.from)} ➔ ${c.bold(ep.changes.auth.to)}`
        );
      }
      if (ep.changes?.effect) {
        lines.push(
          `      effect: ${c.dim(ep.changes.effect.from)} ➔ ${c.bold(ep.changes.effect.to)}`
        );
      }
      if (ep.changes?.confidence) {
        lines.push(
          `      confidence: ${c.dim(ep.changes.confidence.from)} ➔ ${c.bold(ep.changes.confidence.to)}`
        );
      }
      if (ep.changes?.parameters && ep.changes.parameters.length > 0) {
        for (const p of ep.changes.parameters) {
          if (p.kind === 'added') {
            lines.push(
              `      parameter added: ${p.in} "${p.name}" (required: ${p.requiredChange?.to ?? 'unknown'})`
            );
          } else if (p.kind === 'removed') {
            lines.push(`      parameter removed: ${p.in} "${p.name}"`);
          } else if (p.kind === 'modified') {
            const reqDesc = p.requiredChange
              ? `required: ${p.requiredChange.from} ➔ ${p.requiredChange.to}`
              : '';
            const typeDesc = p.typeChange
              ? `type: ${p.typeChange.from ?? 'unknown'} ➔ ${p.typeChange.to ?? 'unknown'}`
              : '';
            const details = [reqDesc, typeDesc].filter(Boolean).join(', ');
            lines.push(`      parameter modified: ${p.in} "${p.name}" (${details})`);
          }
        }
      }
    }
  }

  // Risk details
  if (diff.riskFlags.length > 0) {
    lines.push('');
    lines.push(c.bold('Risk Flags:'));
    for (const r of diff.riskFlags) {
      const badge =
        r.severity === 'error'
          ? c.red(`[${r.code}]`)
          : c.yellow(`[${r.code}]`);
      lines.push(`  ${badge} ${c.bold(r.method)} ${r.path}: ${r.message}`);
    }
  }

  // Diagnostics
  if (diff.addedDiagnostics.length > 0 || diff.resolvedDiagnostics.length > 0) {
    lines.push('');
    lines.push(c.bold('Diagnostics:'));
    for (const d of diff.addedDiagnostics) {
      lines.push(
        `  ${c.yellow('+')} [${d.code}] ${d.message} (${d.file ?? ''}:${d.line ?? 0})`
      );
    }
    for (const d of diff.resolvedDiagnostics) {
      lines.push(`  ${c.green('-')} [${d.code}] Resolved: ${d.message}`);
    }
  }

  return lines.join('\n');
}

/**
 * Formats ApiModelDiff into a GitHub-flavored Markdown document suitable for PR comments.
 */
export function formatGitDiffMarkdown(
  diff: ApiModelDiff,
  baseLabel: string,
  headLabel: string
): string {
  const lines: string[] = [];

  lines.push(`## 🔍 Mantis API Surface Diff`);
  lines.push('');
  lines.push(`Comparing **\`${baseLabel}\`** (base) ➔ **\`${headLabel}\`** (head)`);
  lines.push('');

  // Summary table
  lines.push('### Summary');
  lines.push('');
  lines.push('| Metric | Count |');
  lines.push('| :--- | :--- |');
  lines.push(`| Total Base Endpoints | ${diff.summary.totalBase} |`);
  lines.push(`| Total Head Endpoints | ${diff.summary.totalHead} |`);
  lines.push(`| Endpoints Added | ${diff.summary.added} |`);
  lines.push(`| Endpoints Removed | ${diff.summary.removed} |`);
  lines.push(`| Endpoints Modified | ${diff.summary.modified} |`);
  lines.push(`| Breaking Changes | ${diff.summary.breaking} |`);
  lines.push(`| Security Risks | ${diff.summary.security} |`);
  lines.push(`| Reliability Risks | ${diff.summary.reliability} |`);
  lines.push('');

  // Risk flags callout
  if (diff.riskFlags.length > 0) {
    lines.push('### ⚠️ Risk Flags');
    lines.push('');
    lines.push('| Code | Severity | Category | Endpoint | Issue |');
    lines.push('| :--- | :--- | :--- | :--- | :--- |');
    for (const flag of diff.riskFlags) {
      lines.push(
        `| \`${flag.code}\` | **${flag.severity.toUpperCase()}** | ${flag.category} | \`${flag.method} ${flag.path}\` | ${flag.message} |`
      );
    }
    lines.push('');
  } else {
    lines.push('✅ **No breaking, security, or reliability risk flags detected.**');
    lines.push('');
  }

  // Endpoints Table
  const hasChanges =
    diff.addedEndpoints.length > 0 ||
    diff.removedEndpoints.length > 0 ||
    diff.modifiedEndpoints.length > 0;

  if (hasChanges) {
    lines.push('### Endpoint Changes');
    lines.push('');
    lines.push('| Status | Method | Path | Details |');
    lines.push('| :--- | :--- | :--- | :--- |');

    for (const ep of diff.addedEndpoints) {
      lines.push(`| 🟢 **Added** | \`${ep.method}\` | \`${ep.path}\` | New endpoint |`);
    }

    for (const ep of diff.removedEndpoints) {
      lines.push(
        `| 🔴 **Removed** | \`${ep.method}\` | \`${ep.path}\` | Removed route (breaking client contract) |`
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
        `| 🟡 **Modified** | \`${ep.method}\` | \`${ep.path}\` | ${changeParts.join('; ') || 'Metadata change'} |`
      );
    }
    lines.push('');
  }

  // Diagnostics changes
  if (diff.addedDiagnostics.length > 0 || diff.resolvedDiagnostics.length > 0) {
    lines.push('### Diagnostics');
    lines.push('');
    if (diff.addedDiagnostics.length > 0) {
      lines.push('#### ➕ Added Diagnostics');
      for (const d of diff.addedDiagnostics) {
        lines.push(`- **[${d.code}]** ${d.message} (\`${d.file ?? ''}:${d.line ?? 0}\`)`);
      }
      lines.push('');
    }
    if (diff.resolvedDiagnostics.length > 0) {
      lines.push('#### ➖ Resolved Diagnostics');
      for (const d of diff.resolvedDiagnostics) {
        lines.push(`- **[${d.code}]** ${d.message}`);
      }
      lines.push('');
    }
  }

  lines.push('---');
  lines.push('*Generated by [Mantis](https://github.com/amankoli09/Mantis)*');

  return lines.join('\n');
}
