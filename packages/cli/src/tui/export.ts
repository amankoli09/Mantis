import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Report } from '@mantis/core';
import { generateHtmlReport } from '../ui/html-report.js';
import { formatTestTerminal } from '../ui/formatters.js';

export type ExportFormat = 'html' | 'json' | 'txt';

export function formatRunReport(format: ExportFormat, report: Report): string {
  if (format === 'html') return generateHtmlReport(report);
  if (format === 'json') return JSON.stringify(report, null, 2) + '\n';
  return formatTestTerminal(report);
}

export async function exportRunReport(
  projectRoot: string,
  format: ExportFormat,
  report: Report,
  formatter: (format: ExportFormat, report: Report) => string = formatRunReport,
): Promise<string> {
  const root = await fs.realpath(projectRoot);
  const content = formatter(format, report);
  for (let index = 0; index < 10000; index++) {
    const suffix = index ? `-${index}` : '';
    const target = path.join(root, `mantis-report${suffix}.${format}`);
    try {
      await fs.writeFile(target, content, { encoding: 'utf8', flag: 'wx' });
      return target;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error('Could not find an unused report filename');
}
