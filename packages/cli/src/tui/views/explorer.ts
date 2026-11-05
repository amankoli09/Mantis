import type { AppState } from '../state.js';
import { padWidth, truncateWidth } from '../width.js';

export interface ViewOptions { noColor?: boolean }

export function viewExplorer(state: AppState, options: ViewOptions = {}): string[] {
  void options;
  const { width, height } = state;
  const fit = (s: string, w = width) => padWidth(truncateWidth(s, w), w);
  if (width < 80 || height < 24) return [fit(`Terminal too small (now ${width}x${height}, needs 80x24). Make the window bigger or press q to quit.`), ...Array.from({ length: height - 1 }, () => fit(''))];
  const routes = (state.data?.model?.endpoints ?? []).filter((e) => `${e.method} ${e.path}`.toLowerCase().includes(state.filter.toLowerCase()));
  const selected = routes.findIndex((e) => e.id === state.selectedRouteId);
  const endpoint = routes[Math.max(0, selected)];
  const rows = height - 5;
  const listWidth = Math.floor(width * (width >= 100 ? 0.42 : 0.37));
  const detailWidth = width - listWidth - 3;
  const start = Math.max(0, Math.min(Math.max(0, routes.length - rows), Math.max(0, selected - Math.floor(rows / 2))));
  const details: string[] = [];
  if (endpoint) {
    details.push(`${endpoint.method} ${endpoint.path}`);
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
  const scroll = Math.min(state.evidenceScroll, Math.max(0, details.length - rows));
  const lines = [fit(`Routes explorer · ${routes.length} ${routes.length === 1 ? 'route' : 'routes'}   Esc back`), fit(`Filter: ${state.filter}${state.filtering ? '▏' : ''}`), fit(`${start ? `↑ ${start} more` : ''}`)];
  for (let i = 0; i < rows; i++) {
    const route = routes[start + i];
    const label = route ? fit(`${route.method} ${route.path}`, listWidth) : ' '.repeat(listWidth);
    const marked = route && (route.id === state.selectedRouteId || (selected < 0 && i === 0)) ? `\x1b[7m${label}\x1b[27m` : label;
    lines.push(`${marked} │ ${fit(details[scroll + i] ?? '', detailWidth)}`);
  }
  const below = routes.length - start - rows;
  const more = Math.max(0, details.length - scroll - rows);
  lines.push(fit(`${below > 0 ? `↓ ${below} more` : ''}${more ? `   … ${more} more lines` : ''}`));
  lines.push(fit('↑↓ routes   / filter   J/K evidence   Esc back   q quit'));
  return lines.slice(0, height);
}
