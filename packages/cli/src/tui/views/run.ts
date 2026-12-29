import { padWidth, truncateWidth } from '../width.js';
import type { AppState } from '../state.js';
import { summarizeResults } from '../run-coordinator.js';

function page(width: number, height: number, content: string[]): string[] {
  const lines = content.slice(0, height).map((line) => padWidth(truncateWidth(line, width), width));
  while (lines.length < height) lines.push(' '.repeat(width));
  return lines;
}

export function viewBaseUrl(width: number, height: number, value: string, suggestion?: string): string[] {
  return page(width, height, [
    'Base URL of your running server:',
    value,
    ...(suggestion ? [`suggested from ${suggestion}`] : []),
    'Enter confirm   Esc back',
  ]);
}

export function viewPreflightError(width: number, height: number, url: string, error: string): string[] {
  const details = error.split(/\r?\n/).flatMap((line) => {
    const size = Math.max(1, width - 2);
    return line.match(new RegExp(`.{1,${size}}`, 'g')) ?? [''];
  });
  return page(width, height, [
    'Target unreachable',
    `Target: ${url}`,
    '',
    'Mantis could not reach your local API. Check that you opened the backend folder.',
    'Start your API in another terminal (for example, npm run dev),',
    'then use [u] to enter its URL if it differs from the target above.',
    'Mantis can also start supported projects automatically using their start scripts.',
    '',
    'Startup details',
    ...details.slice(0, Math.max(1, height - 13)),
    '',
    '[r] retry  [u] change URL  Esc back',
  ]);
}

export function viewPreflight(width: number, height: number, url: string): string[] {
  return page(width, height, [
    'Preparing local API tests',
    `Target: ${url}`,
    '',
    'Checking the target and attempting automatic startup if needed.',
    'The API may take a few seconds to start.',
  ]);
}

export function viewRunSummary(state: AppState): string[] {
  const summary = summarizeResults(state.run.results);
  const content = [
    state.run.phase === 'cancelled' ? 'Run summary · cancelled' : 'Run summary',
    `${summary.run} of ${state.run.routeIds.length} routes run · ${state.run.durationMs ?? 0} ms`,
    `${summary.passed} passed · ${summary.findings} findings · ${summary.errors} errors · ${summary.skipped} skipped`,
    ...Object.entries(summary.skipReasons).map(([reason, count]) => `  skipped: ${reason} (${count})`),
    `Session: ${state.run.sessionPath ?? 'not saved'}`,
    '',
    'Findings:',
  ];
  const findings = Object.values(state.run.results).flatMap((result) => result.findings ?? [])
    .sort((a, b) => ({ error: 0, warning: 1, info: 2 })[a.severity] - ({ error: 0, warning: 1, info: 2 })[b.severity]);
  let selected = 0;
  const marker = () => selected++ === (state.summaryIndex ?? 0) ? '> ' : '  ';
  content.push(...findings.slice(0, 5).map((finding) => `${marker()}${finding.severity}: ${finding.endpointId} [${finding.ruleId}] ${finding.message}`));
  if (findings.length > 5) content.push(`  +${findings.length - 5} more`);
  const endpoints = state.data?.model?.endpoints ?? [];
  const noAuth = endpoints.filter((endpoint) => (endpoint.effect === 'write' || endpoint.effect === 'destructive') && (!endpoint.auth || endpoint.auth.type === 'none' || endpoint.auth.type === 'unknown'));
  content.push('', 'Write routes: no auth evidence found', 'A proxy or gateway may still protect it.', ...noAuth.slice(0, 5).map((endpoint) => `${marker()}${endpoint.method} ${endpoint.path}`));
  if (noAuth.length > 5) content.push(`  +${noAuth.length - 5} more`);
  const uncertain = endpoints.filter((endpoint) => endpoint.confidence === 'uncertain');
  content.push('', 'Uncertain routes:', ...uncertain.slice(0, 5).map((endpoint) => `${marker()}${endpoint.method} ${endpoint.path}`));
  if (uncertain.length > 5) content.push(`  +${uncertain.length - 5} more`);
  const rows = page(state.width, state.height, content);
  if (state.toast && state.height > 1) rows[state.height - 2] = padWidth(truncateWidth(state.toast.message, state.width), state.width);
  if (state.height > 0) rows[state.height - 1] = padWidth(truncateWidth(`↑↓ select  Enter jump  [e] export  [r] run again${state.run.canSaveConfig ? '  [s] save config' : ''}  Esc back`, state.width), state.width);
  return rows;
}

export function summaryRouteIds(state: AppState): string[] {
  const findings = Object.values(state.run.results).flatMap((result) => result.findings ?? [])
    .sort((a, b) => ({ error: 0, warning: 1, info: 2 })[a.severity] - ({ error: 0, warning: 1, info: 2 })[b.severity]);
  const endpoints = state.data?.model?.endpoints ?? [];
  return [
    ...findings.slice(0, 5).map((finding) => finding.endpointId),
    ...endpoints.filter((endpoint) => (endpoint.effect === 'write' || endpoint.effect === 'destructive') && (!endpoint.auth || endpoint.auth.type === 'none' || endpoint.auth.type === 'unknown')).slice(0, 5).map((endpoint) => endpoint.id),
    ...endpoints.filter((endpoint) => endpoint.confidence === 'uncertain').slice(0, 5).map((endpoint) => endpoint.id),
  ];
}
