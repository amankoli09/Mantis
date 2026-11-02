import type { AppState } from '../state.js';
import { padWidth, truncateWidth } from '../width.js';

export interface ViewOptions {
  noColor?: boolean;
}

export function viewExplorer(state: AppState, options: ViewOptions = {}): string[] {
  const width = state.width;
  const height = state.height;
  const noColor = Boolean(options.noColor);

  const bold = noColor ? (s: string) => s : (s: string) => `\x1b[1m${s}\x1b[0m`;
  const dim = noColor ? (s: string) => s : (s: string) => `\x1b[2m${s}\x1b[0m`;
  const green = noColor ? (s: string) => s : (s: string) => `\x1b[32m${s}\x1b[0m`;

  const lines: string[] = [];

  // Top header line
  const routesCount = state.data?.routesCount ?? 0;
  const leftHeader = `${bold('Routes explorer: next step')} ${dim(`· ${routesCount} routes`)}`;
  const rightHeader = dim('Esc back');
  const headerContent = `${leftHeader}   ${rightHeader}`;
  lines.push(padWidth(truncateWidth(headerContent, width), width));

  lines.push(padWidth('', width));

  // Placeholder box
  const boxWidth = Math.min(width - 4, 80);
  const innerWidth = boxWidth - 4;
  const topBorder = `╭─ ${green(bold('Routes Explorer (Next Step)'))} ${'─'.repeat(Math.max(0, boxWidth - 32))}╮`;
  lines.push(padWidth(topBorder, width));
  lines.push(padWidth(`│ ${' '.repeat(innerWidth + 2)}│`, width));
  lines.push(padWidth(`│   ${dim('Interactive split-pane endpoint & evidence explorer is coming in Step 2.')} ${' '.repeat(Math.max(0, innerWidth - 72))}│`, width));
  lines.push(padWidth(`│   ${bold('Press Esc')} ${dim('to return to the home screen.')} ${' '.repeat(Math.max(0, innerWidth - 37))}│`, width));
  lines.push(padWidth(`│ ${' '.repeat(innerWidth + 2)}│`, width));
  const bottomBorder = `╰${'─'.repeat(boxWidth - 2)}╯`;
  lines.push(padWidth(bottomBorder, width));

  // Fill remaining height up to height - 1
  while (lines.length < height - 1) {
    lines.push(padWidth('', width));
  }

  // Footer line
  const footer = `${bold('Esc')} ${dim('back')}   ${bold('q')} ${dim('quit')}`;
  lines.push(padWidth(truncateWidth(footer, width), width));

  // Ensure exact line count
  return lines.slice(0, height).map((l) => padWidth(truncateWidth(l, width), width));
}

