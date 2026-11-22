import path from 'node:path';
import { promises as fs } from 'node:fs';
import { exportOpenApi, generateSarifFromModel, filterDiagnostics, parseBaseline, readBoundedFile, BASELINE_FILE_BYTES, InputFileTooLargeError, InputBoundsError, type Baseline } from '@mantis/core';
import { detectProjectFramework, loadProjectAdapter, MIXED_FRAMEWORK_MESSAGE, NO_FRAMEWORK_MESSAGE } from '../framework.js';
import type { ApiModel } from '@mantis/core';
import { resolveSafeOutputPath } from '@mantis/runner';
import { formatScanTerminal } from '../ui/formatters.js';

export interface ScanCliOptions {
  json?: boolean;
  openapi?: boolean;
  out?: string;
  sarif?: string;
  verbose?: boolean;
  noBaseline?: boolean;
  baseline?: string;
}

/**
 * Executes the `mantis scan <path>` command.
 * Exits with:
 * - 0 on successful scan
 * - 2 on detection failure or invalid path
 * - 3 on unexpected internal error
 */
export async function scanCommand(
  targetPath: string,
  options: ScanCliOptions = {},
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

  let safeSarifPath: string | undefined;
  if (options.sarif) {
    try {
      safeSarifPath = resolveSafeOutputPath(options.sarif);
    } catch (err) {
      console.error(`Safety Error: ${(err as Error).message}`);
      return 2;
    }
  }

  const resolvedPath = path.resolve(targetPath);

  // 1. Check directory existence and detect Express
  try {
    const stat = await fs.stat(resolvedPath);
    if (!stat.isDirectory()) {
      console.error(`Error: Path "${targetPath}" is not a directory.`);
      return 2;
    }
  } catch {
    console.error(`Error: Target directory "${targetPath}" does not exist.`);
    return 2;
  }

  const detection = await detectProjectFramework(resolvedPath);
  if (detection.status !== 'selected') {
    console.error(detection.status === 'ambiguous' ? MIXED_FRAMEWORK_MESSAGE : NO_FRAMEWORK_MESSAGE);
    return 2;
  }

  // 2. Run static scan
  let model: ApiModel;
  const adapter = await loadProjectAdapter(resolvedPath);
  if (detection.framework === 'fastify') {
    try { model = await adapter.scan(resolvedPath); }
    catch (err) { console.error((err as Error).message); return 2; }
  } else model = await adapter.scan(resolvedPath);

  // 3. Filter diagnostics against baseline (unless --no-baseline is specified)
  let baselinedDiagnosticsCount = 0;
  const isBaselineDisabled = options.noBaseline === true || (options.baseline as unknown) === false;
  if (!isBaselineDisabled) {
    const customPath = typeof options.baseline === 'string' ? options.baseline : undefined;
    const baselineCandidate = customPath
      ? resolveSafeOutputPath(customPath)
      : path.join(resolvedPath, '.mantis', 'baseline.json');
    try {
      const rawBaseline = await readBoundedFile(baselineCandidate, 'baseline', BASELINE_FILE_BYTES);
      const baseline: Baseline = parseBaseline(rawBaseline);
      const filterResult = filterDiagnostics(model.diagnostics, baseline, [], resolvedPath);
      model.diagnostics = filterResult.activeDiagnostics;
      baselinedDiagnosticsCount = filterResult.baselinedDiagnostics.length;
    } catch (error) {
      if (error instanceof InputFileTooLargeError || error instanceof InputBoundsError) {
        console.error(`Error: ${error.message}`);
        return 2;
      }
      // Baseline does not exist or is unreadable; proceed with no baseline
    }
  }

  // 4. Write SARIF report if requested
  if (safeSarifPath) {
    const sarifLog = generateSarifFromModel(model, { projectRoot: resolvedPath });
    await fs.writeFile(safeSarifPath, JSON.stringify(sarifLog, null, 2), 'utf-8');
    if (!options.json && !options.openapi) {
      console.log(`SARIF 2.1.0 report written to ${options.sarif}`);
    }
  }

  // 5. Output results
  if (options.openapi) {
    const openApiSpec = exportOpenApi(model);
    const jsonOutput = JSON.stringify(openApiSpec, null, 2);
    if (options.out) {
      await fs.writeFile(safeOutPath!, jsonOutput, 'utf-8');
      console.log(`OpenAPI specification written to ${options.out}`);
    } else {
      console.log(jsonOutput);
    }
    return 0;
  }

  if (options.json) {
    const jsonOutput = JSON.stringify(model, null, 2);
    if (options.out) {
      await fs.writeFile(safeOutPath!, jsonOutput, 'utf-8');
      console.log(`API Model written to ${options.out}`);
    } else {
      console.log(jsonOutput);
    }
    return 0;
  }

  let formatted = formatScanTerminal(model, { verbose: options.verbose });
  if (baselinedDiagnosticsCount > 0) {
    formatted += `\n\nℹ ${baselinedDiagnosticsCount} diagnostic(s) suppressed by baseline (run with --no-baseline to report all).`;
  }

  if (options.out) {
    await fs.writeFile(safeOutPath!, formatted, 'utf-8');
    console.log(`Scan summary written to ${options.out}`);
  } else {
    console.log(formatted);
  }

  return 0;
}
