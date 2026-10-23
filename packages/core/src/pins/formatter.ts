import type { PinReplayResult, PinReplaySummary } from './types.js';

export function computePinSummary(results: PinReplayResult[]): PinReplaySummary {
  return {
    total: results.length,
    fixed: results.filter((r) => r.state === 'fixed').length,
    stillFailing: results.filter((r) => r.state === 'still-failing').length,
    regressed: results.filter((r) => r.state === 'regressed').length,
    changed: results.filter((r) => r.state === 'changed').length,
    skipped: results.filter((r) => r.state === 'skipped').length,
  };
}

export function formatPinsTerminal(results: PinReplayResult[]): string {
  if (results.length === 0) {
    return 'No regression pins found in .mantis/pins/.\n';
  }

  const lines: string[] = [];
  lines.push('');
  lines.push('📌 Mantis Regression Pin Replay');
  lines.push('================================================================');

  for (const r of results) {
    let stateBadge = '';
    switch (r.state) {
      case 'fixed':
        stateBadge = '🟢 FIXED       ';
        break;
      case 'regressed':
        stateBadge = '🔴 REGRESSED   ';
        break;
      case 'still-failing':
        stateBadge = '🟡 STILL FAILING';
        break;
      case 'changed':
        stateBadge = '🟣 CHANGED     ';
        break;
      case 'skipped':
        stateBadge = '⚪ SKIPPED     ';
        break;
    }

    lines.push(`${stateBadge} [${r.pin.fingerprint}] ${r.pin.endpointId}`);
    lines.push(`   Expected : ${r.pin.expectedBehavior.description}`);
    lines.push(`   Result   : ${r.message}`);
    lines.push(`   Source   : ${r.pin.source.file}:${r.pin.source.line}`);
    lines.push('');
  }

  const summary = computePinSummary(results);
  lines.push('----------------------------------------------------------------');
  lines.push(
    `Summary: ${summary.total} pins evaluated | ${summary.fixed} fixed | ${summary.regressed} regressed | ${summary.stillFailing} still failing | ${summary.changed} changed | ${summary.skipped} skipped`,
  );

  if (summary.fixed > 0) {
    lines.push('💡 Tip: Run `mantis pin prune` to remove verified fixed pins.');
  }

  if (summary.regressed > 0) {
    lines.push('❌ REGRESSION FAILURE: 1 or more regression pins failed assertion!');
  }

  lines.push('');
  return lines.join('\n');
}

export function formatPinsJson(results: PinReplayResult[]): string {
  const summary = computePinSummary(results);
  return JSON.stringify(
    {
      summary,
      results: results.map((r) => ({
        fingerprint: r.pin.fingerprint,
        endpointId: r.pin.endpointId,
        state: r.state,
        message: r.message,
        skipReason: r.skipReason,
        ruleId: r.pin.expectedBehavior.ruleId,
        assertion: r.pin.expectedBehavior.assertion,
        lastKnownState: r.pin.lastKnownState,
        source: r.pin.source,
      })),
    },
    null,
    2,
  );
}
