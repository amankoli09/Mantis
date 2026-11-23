import path from 'node:path';
import { promises as fs } from 'node:fs';
import {
  analyzeAuthAudit,
  formatAuditJson,
  formatAuditMarkdown,
  formatAuditTerminal,
  type RunnerConfig,
} from '@mantis/core';
import { loadProjectAdapter, MIXED_FRAMEWORK_MESSAGE, NO_FRAMEWORK_MESSAGE } from '../framework.js';
import { loadConfig, resolveSafeOutputPath } from '@mantis/runner';

export interface AuditCliOptions {
  config?: string;
  json?: boolean;
  markdown?: boolean;
  out?: string;
  failOn?: string;
  noColor?: boolean;
}

/**
 * Executes the `mantis audit [path]` command.
 * Strictly static analysis: sends zero network requests.
 * Exits with:
 * - 0 on clean audit (or when findings are below --fail-on threshold)
 * - 1 if --fail-on review-first is specified and review-first list is non-empty
 * - 2 on configuration error, invalid path, or framework detection failure
 * - 3 on internal error
 */
export async function auditCommand(
  targetDir: string = '.',
  options: AuditCliOptions = {},
): Promise<number> {
  let safeOutPath: string | undefined;
  if (options.out) {
    try {
      safeOutPath = resolveSafeOutputPath(options.out);
    } catch (err) {
      console.error(`Safety Error: ${(err as Error).message}`);
      return 2;
    }
  }

  const resolvedPath = path.resolve(targetDir);

  // 1. Verify directory exists and select the framework adapter
  try {
    const stat = await fs.stat(resolvedPath);
    if (!stat.isDirectory()) {
      console.error(`Error: Path "${targetDir}" is not a directory.`);
      return 2;
    }
  } catch {
    console.error(`Error: Target directory "${targetDir}" does not exist.`);
    return 2;
  }

  let adapter;
  try {
    adapter = await loadProjectAdapter(resolvedPath);
  } catch (err) {
    const message = (err as Error).message;
    if (message === MIXED_FRAMEWORK_MESSAGE || message === NO_FRAMEWORK_MESSAGE) {
      console.error('Error: ' + message);
      return 2;
    }
    console.error('Scan Error: ' + message);
    return 3;
  }

  // 2. Load runner configuration if available
  let config: RunnerConfig | null = null;
  try {
    if (options.config) {
      config = await loadConfig(options.config);
    } else {
      // Look for mantis.config.json in target directory or current working directory
      const targetConfigPath = path.join(resolvedPath, 'mantis.config.json');
      const rootConfigPath = path.join(process.cwd(), 'mantis.config.json');

      try {
        await fs.access(targetConfigPath);
        config = await loadConfig(targetConfigPath);
      } catch {
        try {
          await fs.access(rootConfigPath);
          config = await loadConfig(rootConfigPath);
        } catch {
          // No config found, proceed with default null config
          config = null;
        }
      }
    }
  } catch (err) {
    console.error(`Configuration Error: ${(err as Error).message}`);
    return 2;
  }

  // 3. Statically scan application code (zero network traffic)
  let model;
  try {
    model = await adapter.scan(resolvedPath);
  } catch (err) {
    console.error(`Scan Error: ${(err as Error).message}`);
    return 3;
  }

  // 4. Generate Auth and Exposure Audit Report
  const report = analyzeAuthAudit(model, config);

  // 5. Format report
  let formattedOutput: string;
  if (options.json) {
    formattedOutput = formatAuditJson(report);
  } else if (options.markdown) {
    formattedOutput = formatAuditMarkdown(report);
  } else {
    formattedOutput = formatAuditTerminal(report, { noColor: options.noColor });
  }

  // 6. Write to output file or terminal
  if (safeOutPath) {
    try {
      await fs.mkdir(path.dirname(safeOutPath), { recursive: true });
      await fs.writeFile(safeOutPath, formattedOutput, 'utf-8');
      if (!options.json && !options.markdown) {
        console.log(`Wrote audit report to: ${safeOutPath}`);
      }
    } catch (err) {
      console.error(`Output Write Error: ${(err as Error).message}`);
      return 2;
    }
  }

  if (!safeOutPath || (!options.json && !options.markdown)) {
    console.log(formattedOutput);
  }

  // 7. Evaluate exit code based on --fail-on
  if (options.failOn === 'review-first') {
    if (report.summary.reviewFirst > 0) {
      return 1;
    }
  }

  return 0;
}
