import path from 'node:path';
import { promises as fs } from 'node:fs';
import {
  parseOpenApiSpec,
  checkSpecVsModel,
  formatSpecCheckJson,
  formatSpecCheckTerminal,
  formatSpecCheckMarkdown,
  filterFindings,
  parseBaseline,
  type Baseline,
} from '@mantis/core';
import { detectExpress, scanProject } from '@mantis/adapter-express';
import { resolveSafeOutputPath } from '@mantis/runner';

export interface CheckSpecCliOptions {
  json?: boolean;
  markdown?: boolean;
  out?: string;
  failOn?: string;
  baseline?: string;
  noBaseline?: boolean;
  serverBasePath?: string;
}

/**
 * Executes the `mantis check-spec <specFile> [path]` command.
 * Strictly static: performs 0 network requests.
 * Exits with:
 * - 0 when spec and codebase have no discrepancies (or none exceeding --fail-on)
 * - 1 when discrepancies are found (or threshold exceeded)
 * - 2 on invalid file/directory path, parse failure, or framework detection failure
 * - 3 on unexpected internal error
 */
export async function checkSpecCommand(
  specFile: string,
  targetDir: string = '.',
  options: CheckSpecCliOptions = {}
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

  // 1. Validate and parse OpenAPI specification file
  const resolvedSpecPath = path.resolve(specFile);
  let specContent: string;
  try {
    const stat = await fs.stat(resolvedSpecPath);
    if (!stat.isFile()) {
      console.error(`Error: OpenAPI specification path "${specFile}" is not a file.`);
      return 2;
    }
    specContent = await fs.readFile(resolvedSpecPath, 'utf8');
  } catch {
    console.error(`Error: OpenAPI specification file "${specFile}" does not exist.`);
    return 2;
  }

  let parsedSpec;
  try {
    parsedSpec = parseOpenApiSpec(specContent, specFile);
  } catch (err) {
    console.error(`Error parsing OpenAPI specification: ${(err as Error).message}`);
    return 2;
  }

  // 2. Validate target directory and detect framework
  const resolvedTarget = path.resolve(targetDir);
  try {
    const stat = await fs.stat(resolvedTarget);
    if (!stat.isDirectory()) {
      console.error(`Error: Path "${targetDir}" is not a directory.`);
      return 2;
    }
  } catch {
    console.error(`Error: Target directory "${targetDir}" does not exist.`);
    return 2;
  }

  const detection = await detectExpress(resolvedTarget);
  if (!detection.detected) {
    console.error(
      `Error: No Express backend detected at "${targetDir}". Mantis Phase 1 supports Node.js + Express apps.`
    );
    return 2;
  }

  // 3. Statically scan codebase (zero network requests)
  let model;
  try {
    model = await scanProject(resolvedTarget);
  } catch (err) {
    console.error(`Error scanning codebase: ${(err as Error).message}`);
    return 3;
  }

  // 4. Compare OpenAPI specification with extracted API model
  const result = checkSpecVsModel(parsedSpec, model, specFile, {
    serverBasePath: options.serverBasePath,
  });

  // 5. Filter findings using baseline unless disabled
  let baselinedCount = 0;
  const isBaselineDisabled =
    options.noBaseline === true || (options.baseline as unknown) === false;

  if (!isBaselineDisabled) {
    const customPath = typeof options.baseline === 'string' ? options.baseline : undefined;
    const baselineCandidate = customPath
      ? resolveSafeOutputPath(customPath)
      : path.join(resolvedTarget, '.mantis', 'baseline.json');

    try {
      const rawBaseline = await fs.readFile(baselineCandidate, 'utf8');
      const baseline: Baseline = parseBaseline(rawBaseline);
      const filterResult = filterFindings(result.findings, baseline);

      result.findings = filterResult.activeFindings;
      baselinedCount = filterResult.baselinedFindings.length;

      // Recalculate summary metrics after filtering
      result.summary.totalFindings = result.findings.length;
      const byRule: Record<string, number> = {};
      for (const f of result.findings) {
        byRule[f.ruleId] = (byRule[f.ruleId] ?? 0) + 1;
      }
      result.summary.byRule = byRule;
    } catch {
      // Baseline does not exist or unreadable; proceed with unfiltered findings
    }
  }

  // 6. Format output
  let formattedOutput: string;
  if (options.json) {
    formattedOutput = formatSpecCheckJson(result);
  } else if (options.markdown) {
    formattedOutput = formatSpecCheckMarkdown(result, specFile);
  } else {
    formattedOutput = formatSpecCheckTerminal(result, specFile);
    if (baselinedCount > 0) {
      formattedOutput += `\n\nℹ ${baselinedCount} discrepancy finding(s) suppressed by baseline (run with --no-baseline to report all).`;
    }
  }

  // 7. Write to output file or console
  if (safeOutPath) {
    try {
      await fs.mkdir(path.dirname(safeOutPath), { recursive: true });
      await fs.writeFile(safeOutPath, formattedOutput, 'utf-8');
      if (!options.json && !options.markdown) {
        console.log(`Spec check report written to ${options.out}`);
      }
    } catch (err) {
      console.error(`Output Write Error: ${(err as Error).message}`);
      return 2;
    }
  }

  if (!safeOutPath || (!options.json && !options.markdown)) {
    console.log(formattedOutput);
  }

  // 8. Exit code evaluation
  if (options.failOn) {
    const severities =
      options.failOn === 'info'
        ? ['info', 'warning', 'error']
        : options.failOn === 'warning'
          ? ['warning', 'error']
          : ['error'];

    const hasFailing = result.findings.some((f) => severities.includes(f.severity));
    return hasFailing ? 1 : 0;
  }

  return result.findings.length > 0 ? 1 : 0;
}
