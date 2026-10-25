import type { DebugBundle } from './types.js';

/**
 * Formats a DebugBundle into a clean, GitHub-Flavored Markdown summary suitable for issue comments.
 */
export function formatBundleMarkdown(bundle: DebugBundle): string {
  const lines: string[] = [];

  lines.push('### 🪲 Mantis Debug Bundle');
  lines.push('');
  lines.push(`- **Generated At**: \`${bundle.generatedAt}\``);
  lines.push(`- **Mantis Version**: \`${bundle.environment.mantisVersion}\``);
  lines.push(`- **Node.js Version**: \`${bundle.environment.nodeVersion}\``);
  lines.push(`- **Platform**: \`${bundle.environment.osPlatform} (${bundle.environment.osArch})\``);
  lines.push(`- **Framework**: \`${bundle.project.framework}\``);
  lines.push(`- **Anonymized**: \`${bundle.anonymized ? 'Yes (routes and fields masked)' : 'No'}\``);
  lines.push('');

  lines.push('#### 📊 Summary');
  lines.push('');
  lines.push(`- **Total Endpoints**: ${bundle.endpoints.length}`);
  const confirmedCount = bundle.endpoints.filter((e) => e.confidence === 'confirmed').length;
  const uncertainCount = bundle.endpoints.filter((e) => e.confidence === 'uncertain').length;
  lines.push(`- **Confirmed**: ${confirmedCount} | **Uncertain**: ${uncertainCount}`);
  lines.push(`- **Diagnostics**: ${bundle.diagnostics.length}`);
  lines.push('');

  if (bundle.diagnostics.length > 0) {
    lines.push('#### ⚠️ Diagnostics');
    lines.push('');
    lines.push('| Code | Severity | Message | Location |');
    lines.push('| :--- | :--- | :--- | :--- |');
    for (const d of bundle.diagnostics) {
      lines.push(
        `| \`${d.code}\` | ${d.severity} | ${d.message} | ${d.sanitizedLocation ? `\`${d.sanitizedLocation}\`` : '—'} |`
      );
    }
    lines.push('');
  }

  lines.push('#### 🛣️ Extracted Endpoints (Metadata Only)');
  lines.push('');
  lines.push('| Method | Path | Confidence | Reason | Effect | Auth |');
  lines.push('| :--- | :--- | :--- | :--- | :--- | :--- |');
  for (const ep of bundle.endpoints) {
    lines.push(
      `| \`${ep.method}\` | \`${ep.path}\` | ${ep.confidence} | ${ep.confidenceReason ? `\`${ep.confidenceReason}\`` : '—'} | ${ep.effect} | ${ep.authType} |`
    );
  }
  lines.push('');

  if (bundle.findingExcerpt) {
    lines.push('#### 🔍 Finding Excerpt (Opt-In & Sanitized)');
    lines.push('');
    lines.push(`- **Rule**: \`${bundle.findingExcerpt.ruleId}\``);
    lines.push(`- **Endpoint**: \`${bundle.findingExcerpt.endpointId}\``);
    lines.push(`- **Message**: ${bundle.findingExcerpt.message}`);
    lines.push('');
    if (bundle.findingExcerpt.sanitizedRequest) {
      lines.push('```http');
      lines.push(`${bundle.findingExcerpt.sanitizedRequest.method} ${bundle.findingExcerpt.sanitizedRequest.url}`);
      for (const [hk, hv] of Object.entries(bundle.findingExcerpt.sanitizedRequest.headers)) {
        lines.push(`${hk}: ${hv}`);
      }
      if (bundle.findingExcerpt.sanitizedRequest.body !== undefined) {
        lines.push('');
        lines.push(
          typeof bundle.findingExcerpt.sanitizedRequest.body === 'string'
            ? bundle.findingExcerpt.sanitizedRequest.body
            : JSON.stringify(bundle.findingExcerpt.sanitizedRequest.body, null, 2)
        );
      }
      lines.push('```');
      lines.push('');
    }
    if (bundle.findingExcerpt.sanitizedResponse) {
      lines.push('```http');
      lines.push(`HTTP/1.1 ${bundle.findingExcerpt.sanitizedResponse.status}`);
      for (const [hk, hv] of Object.entries(bundle.findingExcerpt.sanitizedResponse.headers)) {
        lines.push(`${hk}: ${hv}`);
      }
      if (bundle.findingExcerpt.sanitizedResponse.body !== undefined) {
        lines.push('');
        lines.push(
          typeof bundle.findingExcerpt.sanitizedResponse.body === 'string'
            ? bundle.findingExcerpt.sanitizedResponse.body
            : JSON.stringify(bundle.findingExcerpt.sanitizedResponse.body, null, 2)
        );
      }
      lines.push('```');
      lines.push('');
    }
  }

  lines.push('---');
  lines.push('*Generated with zero network requests and zero telemetry.*');
  lines.push('');

  return lines.join('\n');
}

/**
 * Formats a DebugBundle into a deterministic, pretty-printed JSON string.
 */
export function formatBundleJson(bundle: DebugBundle): string {
  return JSON.stringify(bundle, null, 2) + '\n';
}
