import { selectedRouteIndex, type AppState } from '../state.js';
import { padWidth, truncateWidth } from '../width.js';
import { summarizeResults } from '../run-coordinator.js';

export interface ViewOptions { noColor?: boolean }

function methodPill(method: string, noColor?: boolean): string {
  const m = method.toUpperCase();
  if (noColor) return m;
  switch (m) {
    case 'GET': return `\x1b[42m\x1b[30m\x1b[1m${m}\x1b[0m`;
    case 'POST': return `\x1b[44m\x1b[97m\x1b[1m${m}\x1b[0m`;
    case 'PUT':
    case 'PATCH': return `\x1b[43m\x1b[30m\x1b[1m${m}\x1b[0m`;
    case 'DELETE': return `\x1b[41m\x1b[97m\x1b[1m${m}\x1b[0m`;
    default: return `\x1b[48;5;240m\x1b[97m\x1b[1m${m}\x1b[0m`;
  }
}

export function viewExplorer(state: AppState, options: ViewOptions = {}): string[] {
  const { width, height } = state;
  const fit = (s: string, w = width) => padWidth(truncateWidth(s, w), w);
  if (width < 80 || height < 24) return [fit(`Terminal too small (now ${width}x${height}, needs 80x24). Make the window bigger or press q to quit.`), ...Array.from({ length: height - 1 }, () => fit(''))];
  const routes = (state.data?.model?.endpoints ?? []).filter((e) => `${e.method} ${e.path}`.toLowerCase().includes(state.filter.toLowerCase()));
  const selected = selectedRouteIndex(state, routes);
  const endpoint = routes[Math.max(0, selected)];
  const rows = height - 5;
  const listWidth = Math.floor(width * (width >= 100 ? 0.42 : 0.37));
  const detailWidth = width - listWidth - 3;
  const start = Math.max(0, Math.min(Math.max(0, routes.length - rows), Math.max(0, selected - Math.floor(rows / 2))));
  const details: string[] = [];
  if (endpoint) {
    details.push(`${endpoint.method} ${endpoint.path}`);
    const last = state.run.results[endpoint.id];
    if (last) {
      details.push('Last run:');
      if (last.status === 'skipped') details.push(`  skipped: ${last.message ?? 'unknown'}`);
      else if (last.execution) {
        const execution = last.execution;
        details.push(`  ${execution.request.method} ${execution.request.url}`);
        details.push(`  ${execution.response?.status ?? execution.error?.kind ?? 'unknown'} · ${execution.durationMs} ms`);
        if (execution.response) {
          const body = [...execution.response.body].filter((char) => { const code = char.codePointAt(0)!; return code === 10 || code === 13 || code >= 32 && (code < 127 || code > 159); }).join('');
          details.push(...body.split(/\r?\n/).slice(0, 20).map((line) => `  ${line}`));
          if (execution.response.truncated || body.split(/\r?\n/).length > 20) details.push('  [truncated]');
        }
        for (const finding of last.findings ?? []) details.push(`  [${finding.ruleId}] ${finding.message}`);
      } else if (last.message) details.push(`  ${last.message}`);
    }
    if (endpoint.confidence === 'uncertain') {
      details.push(`Uncertain: ${endpoint.confidenceReason ?? 'unknown'}`);
      details.push('This route could not be fully resolved.');
      const diagnostic = state.data?.model?.diagnostics.find((d) => d.code === endpoint.confidenceReason && d.file === endpoint.provenance.filePath);
      if (diagnostic) details.push(`Reason: ${diagnostic.message}`);
    }
    details.push(`Source: ${endpoint.provenance.filePath}:${endpoint.provenance.line}:${endpoint.provenance.column ?? 0}`);
    details.push(`Confidence: ${endpoint.confidence ?? 'unknown'}`, `Effect: ${endpoint.effect ?? 'unknown'}`);
    if (endpoint.effectEvidence) details.push(`  ${endpoint.effectEvidence.signal} (${endpoint.effectEvidence.filePath}:${endpoint.effectEvidence.line})`);
    details.push('Authentication:');
    if (!endpoint.auth || endpoint.auth.type === 'none' || endpoint.auth.type === 'unknown') details.push('no auth evidence found', 'A proxy or gateway may still protect it.');
    else {
      details.push(`${endpoint.auth.type}: ${endpoint.auth.evidence?.signal ?? 'unknown'}`);
      if (endpoint.auth.evidence) details.push(`  ${endpoint.auth.evidence.filePath}:${endpoint.auth.evidence.line}`);
    }
    details.push('Parameters:');
    if (!endpoint.params.length) details.push('  none found');
    for (const param of endpoint.params) details.push(`  ${param.in} ${param.name}: ${param.type ?? 'unknown'} · required ${param.required} · ${param.provenance?.kind ?? 'unknown'}`);
    details.push('Request body:', endpoint.requestBody ? `  ${endpoint.requestBody.contentType} · ${endpoint.requestBody.provenance?.kind ?? 'unknown'}` : '  unknown');
    details.push('Responses:');
    if (!endpoint.responses.length) details.push('  unknown');
    for (const response of endpoint.responses) details.push(`  ${response.statusCode}: ${response.description ?? 'unknown'}`);
    details.push('Middleware:');
    if (!endpoint.middleware.length) details.push('  none found');
    for (const middleware of endpoint.middleware) details.push(`  ${typeof middleware === 'string' ? middleware : middleware.name}`);
    details.push('Path chain:');
    if (!endpoint.mountChain?.length) details.push('  none found');
    for (const mount of endpoint.mountChain ?? []) details.push(`  ${mount.filePath}:${mount.line} ${state.sourceLines[`${mount.filePath}:${mount.line}`] ?? ''}`);
  } else details.push('No matching routes');
  const tab = state.detailTab ?? 0;
  const section = (heading: string, end?: string) => {
    const first = details.indexOf(heading);
    const last = end ? details.indexOf(end, first + 1) : details.length;
    return first < 0 ? [] : details.slice(first, last < 0 ? details.length : last);
  };
  let panel = details;
  if (tab === 1 && endpoint) {
    panel = [`${endpoint.method} ${endpoint.path}`, '', ...section('Parameters:', 'Middleware:')];
  } else if (tab === 2 && endpoint) {
    panel = [`${endpoint.method} ${endpoint.path}`, '', ...details.filter(line =>
      line.startsWith('Source:') || line.startsWith('Confidence:') || line.startsWith('Effect:') ||
      line.startsWith('Uncertain:') || line.startsWith('Reason:') || line === 'This route could not be fully resolved.'),
      '', ...section('Authentication:', 'Parameters:'), '', ...section('Middleware:', 'Path chain:'), ...section('Path chain:')];
  } else if (tab === 3 && endpoint) {
    const last = state.run.results[endpoint.id];
    panel = [`${endpoint.method} ${endpoint.path}`, '', 'Run results:',
      ...(last ? section('Last run:', 'Source:') : ['  No result yet. Press R to run permitted routes.'])];
  }
  if (state.showHelp) panel = [
    'Keyboard shortcuts', '', '↑ / ↓     Select a route', 'Tab / ←→   Switch detail tabs',
    '/         Filter by method or path', 'Space     Mark a route for testing',
    'R         Run permitted tests', 'S         Open run summary',
    'J / K     Scroll detail panel', '?         Close this help', 'Esc       Back to home',
  ];
  const scroll = Math.min(state.evidenceScroll, Math.max(0, panel.length - rows));
  const counts = summarizeResults(state.run.results);
  const completed = Object.keys(state.run.results).length;
  const total = state.run.routeIds.length;
  const filled = total ? Math.min(10, Math.floor(completed * 10 / total)) : 0;
  const progress = state.run.phase === 'running' || state.run.phase === 'cancelling'
    ? `Running ${completed}/${total} [${'='.repeat(filled)}${' '.repeat(10 - filled)}] · ${counts.findings} findings · ${counts.skipped} skipped` : '';
  const noColor = options.noColor;
  const dim = (s: string) => (noColor ? s : `\x1b[90m${s}\x1b[0m`);
  const bold = (s: string) => (noColor ? s : `\x1b[1m\x1b[97m${s}\x1b[0m`);
  const cyan = (s: string) => (noColor ? s : `\x1b[36m${s}\x1b[0m`);

  const headerText = progress || `>_ Routes explorer · ${routes.length} ${routes.length === 1 ? 'route' : 'routes'}   Esc back`;
  const tabs = ['Overview', 'Request', 'Evidence', 'Results'];
  const tabBar = tabs.map((label, index) => index === tab
    ? (noColor ? `[${label}]` : `\x1b[1m\x1b[36m[${label}]\x1b[0m`)
    : dim(label)).join(' ');
  const lines = [
    bold(fit(headerText)),
    cyan(fit(`Filter: ${state.filter || (state.filtering ? '' : 'all routes')}${state.filtering ? '▏' : ''}   ·   ${state.markedRouteIds.length} marked`)),
    `${dim(fit(start ? `↑ ${start} more` : 'ROUTES', listWidth))} ${dim('│')} ${truncateWidth(tabBar, detailWidth)}`,
  ];
  for (let i = 0; i < rows; i++) {
    const route = routes[start + i];
    const icon = route ? ({ passed: '✓', finding: '✗', error: '!', skipped: '-' } as const)[state.run.results[route.id]?.status] ?? ' ' : ' ';
    const mark = route && state.markedRouteIds.includes(route.id) ? '*' : ' ';
    const plainLabel = route ? fit(`${icon} ${route.method} ${route.path}${mark === '*' ? ' *' : ''}`, listWidth) : ' '.repeat(listWidth);
    const isSelected = Boolean(route && start + i === selected);
    let renderedLabel = plainLabel;
    if (isSelected) {
      renderedLabel = noColor ? fit('› ' + plainLabel.slice(2), listWidth) : `\x1b[7m${plainLabel}\x1b[27m`;
    } else if (route && !noColor) {
      const pill = methodPill(route.method, noColor);
      renderedLabel = plainLabel.replace(route.method, pill);
    }
    const rawDetail = panel[scroll + i] ?? '';
    const detailText = fit(rawDetail, detailWidth);
    let styledDetail = detailText;
    if (!noColor && rawDetail) {
      if (scroll + i === 0 && state.showHelp) styledDetail = bold(detailText);
      else if (scroll + i === 0 && endpoint) {
        const pill = methodPill(endpoint.method, noColor);
        styledDetail = detailText.replace(endpoint.method, pill);
      } else if (rawDetail.endsWith(':') && !rawDetail.startsWith(' ')) {
        styledDetail = `\x1b[1m\x1b[36m${detailText}\x1b[0m`;
      } else if (rawDetail.startsWith('Confidence: confirmed')) {
        styledDetail = detailText.replace('confirmed', '\x1b[32mconfirmed\x1b[0m');
      } else if (rawDetail.startsWith('Confidence: uncertain')) {
        styledDetail = detailText.replace('uncertain', '\x1b[33muncertain\x1b[0m');
      } else if (rawDetail.startsWith('Uncertain:') || rawDetail.startsWith('Reason:')) {
        styledDetail = `\x1b[33m${detailText}\x1b[0m`;
      } else if (rawDetail.startsWith('Effect: destructive')) {
        styledDetail = detailText.replace('destructive', '\x1b[31mdestructive\x1b[0m');
      } else if (rawDetail.startsWith('Effect: write')) {
        styledDetail = detailText.replace('write', '\x1b[33mwrite\x1b[0m');
      } else if (rawDetail.startsWith('Effect: read')) {
        styledDetail = detailText.replace('read', '\x1b[32mread\x1b[0m');
      } else if (
        rawDetail.startsWith('Source:') ||
        rawDetail === '  none found' ||
        rawDetail === '  unknown' ||
        rawDetail === 'A proxy or gateway may still protect it.'
      ) {
        styledDetail = `\x1b[90m${detailText}\x1b[0m`;
      }
    }
    lines.push(`${renderedLabel} ${dim('│')} ${styledDetail}`);
  }
  const below = routes.length - start - rows;
  const more = Math.max(0, panel.length - scroll - rows);
  lines.push(dim(fit(`${below > 0 ? `↓ ${below} more` : ''}${more ? `   … ${more} more lines` : ''}`)));
  lines.push(dim(fit('↑↓ routes   Tab/←→ details   / filter   Space mark   R run   S summary   ? help   J/K scroll   Esc back')));
  return lines.slice(0, height);
}
