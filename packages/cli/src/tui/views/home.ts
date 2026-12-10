import type { AppState } from '../state.js';
import {
  MANTIS_WORDMARK_LINES,
  MANTIS_TAGLINE,
} from '../logo.js';
import { stringWidth, padWidth, truncateWidth } from '../width.js';

export interface ViewOptions {
  noColor?: boolean;
}

/**
 * Shortens a filesystem path by replacing homedir with ~
 */
function shortenPath(p: string): string {
  const home = process.env.HOME || process.env.USERPROFILE || '';
  if (home && p.startsWith(home)) {
    return '~' + p.slice(home.length);
  }
  return p;
}

export function viewHome(state: AppState, options: ViewOptions = {}): string[] {
  const width = state.width;
  const height = state.height;
  const noColor = Boolean(options.noColor);

  // Styling helpers honoring noColor
  const bold = noColor ? (s: string) => s : (s: string) => `\x1b[1m${s}\x1b[0m`;
  const dim = noColor ? (s: string) => s : (s: string) => `\x1b[2m${s}\x1b[0m`;
  const brightGreen = noColor ? (s: string) => s : (s: string) => `\x1b[92m${s}\x1b[0m`;
  const cyan = noColor ? (s: string) => s : (s: string) => `\x1b[36m${s}\x1b[0m`;
  const brightCyan = noColor ? (s: string) => s : (s: string) => `\x1b[96m${s}\x1b[0m`;
  const blue = noColor ? (s: string) => s : (s: string) => `\x1b[34m${s}\x1b[0m`;
  const magenta = noColor ? (s: string) => s : (s: string) => `\x1b[35m${s}\x1b[0m`;
  const yellow = noColor ? (s: string) => s : (s: string) => `\x1b[33m${s}\x1b[0m`;
  const white = noColor ? (s: string) => s : (s: string) => `\x1b[97m${s}\x1b[0m`;
  const reverse = (s: string) => `\x1b[7m${s}\x1b[27m`;

  // 1. Minimum size guard
  if (width < 80 || height < 24) {
    const lines: string[] = [];
    const msg = `Terminal too small (now ${width}x${height}, needs 80x24). Make the window bigger or press q to quit.`;
    lines.push(padWidth(truncateWidth(msg, width), width));
    while (lines.length < height) {
      lines.push(padWidth('', width));
    }
    return lines;
  }

  const d = state.data;
  // Header line (Row 1)
  const leftHead = `${brightGreen(bold('mantis'))} ${dim('0.2.0-alpha')}`;
  const badgeText = state.run.phase === 'idle' ? 'SAFE · read-only · no requests sent' : 'SAFE · read-only';
  const badge = noColor
    ? `[${badgeText}]`
    : `\x1b[48;5;22m\x1b[97m ${badgeText} \x1b[0m`;

  const headerSpacing = Math.max(1, width - stringWidth(leftHead) - stringWidth(badge));
  const row1 = `${leftHead}${' '.repeat(headerSpacing)}${badge}`;

  // Build full-width information boxes. The home screen intentionally keeps
  // the interface focused on scan status and actions rather than decorative art.
  const rightWidth = width;

  function renderBox(title: string, rows: string[], accent: (s: string) => string): string[] {
    const boxLines: string[] = [];
    const titleDecorated = accent(bold(title));
    const rawTitleLen = title.length;
    const remainingBorder = Math.max(0, rightWidth - rawTitleLen - 6);
    const leftDash = Math.floor(remainingBorder / 2);
    const rightDash = remainingBorder - leftDash;

    const top = `╭─${'─'.repeat(leftDash)} ${titleDecorated} ${'─'.repeat(rightDash)}─╮`;
    const bottom = `╰${'─'.repeat(Math.max(0, rightWidth - 2))}╯`;
    boxLines.push(accent(top));
    for (const r of rows) {
      const visibleW = stringWidth(r);
      const padding = Math.max(0, rightWidth - visibleW - 4);
      boxLines.push(`${accent('│')}  ${r}${' '.repeat(padding)}${accent('│')}`);
    }
    boxLines.push(accent(bottom));
    return boxLines;
  }

  function formatRow(label: string, value: string): string {
    const paddedLabel = padWidth(label, 9, 'left');
    return `${brightCyan(bold(paddedLabel))} ${white(value)}`;
  }

  // 1. Project Box
  const projectName = d?.projectName ?? 'Detecting...';
  const stack = d?.stack ?? 'Express · JavaScript';
  const folder = shortenPath(d?.folder ?? process.cwd());
  const maxValWidth = rightWidth - 14;
  const projectRows = [
    formatRow('NAME', truncateWidth(projectName, maxValWidth)),
    formatRow('STACK', truncateWidth(stack, maxValWidth)),
    formatRow('FOLDER', truncateWidth(folder, maxValWidth)),
  ];

  // 2. Scan Box
  const routesStr = d
    ? `${d.routesCount} found · ${d.confirmedCount} confirmed · ${d.uncertainCount} uncertain`
    : 'Scanning codebase...';
  const effectsStr = d
    ? `${d.readCount} read · ${d.writeCount} write · ${d.destructiveCount} destructive`
    : 'Evaluating mutations...';
  const authStr = d
    ? `${d.authFoundCount} with evidence · ${d.authMissingCount} mutating with none found`
    : 'Auditing auth chains...';
  const scanTimeStr = d
    ? `${d.filesCount} ${d.filesCount === 1 ? 'file' : 'files'} in ${d.scanMs} ms · ${dim('nothing was run')}`
    : 'Reading static AST...';

  const scanRows = [
    formatRow('ROUTES', truncateWidth(routesStr, maxValWidth)),
    formatRow('EFFECTS', truncateWidth(effectsStr, maxValWidth)),
    formatRow('AUTH', truncateWidth(authStr, maxValWidth)),
    formatRow('SCANNED', truncateWidth(scanTimeStr, maxValWidth)),
  ];

  // 3. Safety Box
  const modeStr = 'read-only · writes off · remote blocked';
  const targetStr = d?.baseUrl
    ? `${d.baseUrl} ${dim('(not checked yet)')}`
    : `not configured ${dim('(local only)')}`;
  const lastRunStr = d?.lastSession
    ? `${d.lastSession.date} · ${d.lastSession.findingsCount} ${d.lastSession.findingsCount === 1 ? 'finding' : 'findings'} (${d.lastSession.maxSeverity ?? 'info'})`
    : 'no test run yet';

  const safetyRows = [
    formatRow('MODE', truncateWidth(modeStr, maxValWidth)),
    formatRow('TARGET', truncateWidth(targetStr, maxValWidth)),
    formatRow('LAST RUN', truncateWidth(lastRunStr, maxValWidth)),
  ];

  // 4. Start Box (Interactive Menu)
  const hasSession = Boolean(d?.lastSession);
  const menuItems = [
    { label: 'Explore routes and evidence', shortcut: 'Enter', disabled: false },
    { label: 'View findings from the last run', shortcut: 'f', disabled: !hasSession },
    { label: 'Run local read-only tests', shortcut: 't', disabled: false },
  ];

  const startRows = menuItems.map((item, idx) => {
    const isSelected = state.selectedMenuIndex === idx;
    const prefix = isSelected ? '> ' : '  ';
    const rowContent = `${prefix}${item.label.padEnd(35)} ${item.shortcut}`;
    let styled = rowContent;

    if (item.disabled && idx !== 0) {
      styled = dim(rowContent);
    }
    if (isSelected) {
      styled = reverse(padWidth(truncateWidth(rowContent, rightWidth - 4), rightWidth - 4));
    }
    return styled;
  });

  if (state.toast) {
    startRows.push(yellow(`  ★ ${state.toast.message}`));
  }

  // Combine right-column content
  const safetyBox = renderBox('Safety', safetyRows, yellow);
  const rightColumnLines: string[] = [
    ...MANTIS_WORDMARK_LINES.map((l) => brightGreen(bold(l))),
    '',
    `${dim('◆')} ${cyan(MANTIS_TAGLINE)}`,
    '',
    ...renderBox('Project', projectRows, cyan),
    ...renderBox('Scan', scanRows, blue),
    ...(height >= 29 ? safetyBox : [dim('Safety: read-only · writes off · remote blocked')]),
    ...renderBox('Start', startRows, magenta),
  ];

  // Compose overall page
  const fullPageLines: string[] = [];
  fullPageLines.push(row1);
  fullPageLines.push(''); // blank row 2

  for (const r of rightColumnLines) {
    fullPageLines.push(r);
  }

  // Help overlay if active
  if (state.showHelp) {
    const helpLines = [
      '╭─ Help: Keybindings ──────────────────────────╮',
      '│  ↑ / ↓      Navigate menu items              │',
      '│  Enter      Open selected screen             │',
      '│  Esc        Back to Home / Close Help        │',
      '│  f          View findings from last run      │',
      '│  t          Run local read-only tests        │',
      '│  ?          Toggle this help overlay         │',
      '│  q          Quit Mantis cleanly              │',
      '╰──────────────────────────────────────────────╯',
    ];
    // Overlay at line 4
    for (let i = 0; i < helpLines.length; i++) {
      const lineIdx = 4 + i;
      if (lineIdx < fullPageLines.length) {
        fullPageLines[lineIdx] = padWidth(yellow(helpLines[i]!), width, 'center');
      }
    }
  }

  // Footer line
  while (fullPageLines.length < height - 1) {
    fullPageLines.push('');
  }

  const footer = `${bold('↑↓')} ${dim('choose')}   ${bold('Enter')} ${dim('open')}   ${bold('?')} ${dim('help')}   ${bold('q')} ${dim('quit')}`;
  fullPageLines.splice(height - 1, fullPageLines.length, footer);

  // Clamp and pad all lines to exact terminal dimensions
  return fullPageLines.slice(0, height).map((l) => padWidth(truncateWidth(l, width), width));
}

