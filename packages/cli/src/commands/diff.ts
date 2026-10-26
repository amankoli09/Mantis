import path from 'node:path';
import { promises as fs } from 'node:fs';
import {
  validateModel,
  validateReport,
  generateHtmlReport,
  diffModels,
  generateSarifFromDiff,
  type ApiModel,
  type ApiModelDiff,
} from '@mantis/core';
import { scanProject, detectExpress } from '@mantis/adapter-express';
import { resolveSafeOutputPath } from '@mantis/runner';
import {
  diffApiModels,
  diffReports,
  formatApiModelDiffTerminal,
  formatReportDiffTerminal,
} from '../analysis/diff.js';
import {
  checkGitInstalled,
  isGitRepository,
  isShallowRepository,
  getWorkingTreeStatus,
  materializeGitRef,
} from '../git/archive.js';
import {
  formatGitDiffTerminal,
  formatGitDiffMarkdown,
} from '../ui/diff-formatters.js';

export interface DiffCliOptions {
  json?: boolean;
  html?: boolean;
  markdown?: boolean;
  sarif?: string;
  out?: string;
  root?: string;
  baseModel?: string;
  failOn?: string;
}

/**
 * Executes the `mantis diff` command.
 *
 * Supports:
 * 1. Legacy file-based diff: `mantis diff <fileA.json> <fileB.json>`
 * 2. Git ref-based API surface diff: `mantis diff <baseRef> [headRef]` or `mantis diff --base-model <file> [headRef]`
 */
export async function diffCommand(
  targetA?: string,
  targetB?: string,
  options: DiffCliOptions = {}
): Promise<number> {
  try {
    // Validate --out path safety if provided
    let safeOutPath: string | undefined;
    if (options.out) {
      try {
        safeOutPath = resolveSafeOutputPath(options.out);
      } catch (err) {
        console.error(`Safety Error: ${(err as Error).message}`);
        return 2;
      }
    }

    // Validate --sarif path safety if provided
    let safeSarifPath: string | undefined;
    if (options.sarif) {
      try {
        safeSarifPath = resolveSafeOutputPath(options.sarif);
      } catch (err) {
        console.error(`Safety Error: ${(err as Error).message}`);
        return 2;
      }
    }

    // Validate --root if specified
    if (options.root) {
      const resolvedRoot = path.resolve(process.cwd(), options.root);
      try {
        const stat = await fs.stat(resolvedRoot);
        if (!stat.isDirectory()) {
          console.error(`Error: --root path "${options.root}" is not a directory.`);
          return 2;
        }
      } catch {
        console.error(`Error: --root directory "${options.root}" does not exist.`);
        return 2;
      }
    }

    // Branch 1: Determine if this is a file-based invocation (both targets end in .json or both are existing files)
    const isExplicitFileDiff = await checkIsFileDiff(targetA, targetB, options);
    if (isExplicitFileDiff) {
      return await handleFileDiff(targetA!, targetB!, options, safeOutPath);
    }

    // Branch 2: Git ref / model comparison
    return await handleGitDiff(targetA, targetB, options, safeOutPath, safeSarifPath);
  } catch (err) {
    console.error(`Internal Error: ${(err as Error).message}`);
    return 3;
  }
}

/**
 * Checks whether arguments correspond to the existing file-based diff mode.
 */
async function checkIsFileDiff(
  targetA: string | undefined,
  targetB: string | undefined,
  options: DiffCliOptions
): Promise<boolean> {
  if (options.baseModel || options.root || options.markdown || options.failOn) {
    return false;
  }
  if (!targetA || !targetB) {
    return false;
  }
  if (targetA.endsWith('.json') && targetB.endsWith('.json')) {
    return true;
  }

  try {
    const [statA, statB] = await Promise.all([
      fs.stat(path.resolve(targetA)),
      fs.stat(path.resolve(targetB)),
    ]);
    return statA.isFile() && statB.isFile();
  } catch {
    return false;
  }
}

/**
 * Handles existing file-based diff (comparing two JSON ApiModels or Reports).
 */
async function handleFileDiff(
  fileA: string,
  fileB: string,
  options: DiffCliOptions,
  safeOutPath?: string
): Promise<number> {
  const pathA = path.resolve(fileA);
  const pathB = path.resolve(fileB);

  let rawA: string;
  let rawB: string;

  try {
    rawA = await fs.readFile(pathA, 'utf-8');
  } catch (err) {
    console.error(`Error reading ${fileA}: ${(err as Error).message}`);
    return 2;
  }

  try {
    rawB = await fs.readFile(pathB, 'utf-8');
  } catch (err) {
    console.error(`Error reading ${fileB}: ${(err as Error).message}`);
    return 2;
  }

  let jsonA: unknown;
  let jsonB: unknown;

  try {
    jsonA = JSON.parse(rawA);
  } catch (err) {
    console.error(`Error parsing JSON in ${fileA}: ${(err as Error).message}`);
    return 2;
  }

  try {
    jsonB = JSON.parse(rawB);
  } catch (err) {
    console.error(`Error parsing JSON in ${fileB}: ${(err as Error).message}`);
    return 2;
  }

  const resReportA = validateReport(jsonA);
  const resReportB = validateReport(jsonB);

  if (resReportA.success && resReportB.success && resReportA.data && resReportB.data) {
    const diff = diffReports(resReportA.data, resReportB.data);

    if (options.html) {
      const htmlOutput = generateHtmlReport({
        diff: {
          titleA: fileA,
          titleB: fileB,
          summaryDelta: diff.summaryDelta,
          newFindings: diff.newFindings,
          resolvedFindings: diff.resolvedFindings,
        },
        title: `Mantis Report Diff: ${path.basename(fileA)} vs ${path.basename(fileB)}`,
      });
      if (safeOutPath) {
        await fs.writeFile(safeOutPath, htmlOutput, 'utf-8');
        console.log(`Diff report written to ${options.out}`);
      } else {
        console.log(htmlOutput);
      }
    } else if (options.json) {
      const output = JSON.stringify(diff, null, 2);
      if (safeOutPath) {
        await fs.writeFile(safeOutPath, output, 'utf-8');
        console.log(`Diff report written to ${options.out}`);
      } else {
        console.log(output);
      }
    } else {
      const formatted = formatReportDiffTerminal(diff, fileA, fileB);
      if (safeOutPath) {
        await fs.writeFile(safeOutPath, formatted, 'utf-8');
        console.log(`Diff report written to ${options.out}`);
      } else {
        console.log(formatted);
      }
    }

    const hasRegressions =
      diff.newFindings.length > 0 || diff.summaryDelta.failed > 0;
    return hasRegressions ? 1 : 0;
  }

  const resModelA = validateModel(jsonA);
  const resModelB = validateModel(jsonB);

  if (resModelA.success && resModelB.success && resModelA.data && resModelB.data) {
    const diff = diffApiModels(resModelA.data, resModelB.data);

    if (options.html) {
      const htmlOutput = generateHtmlReport({
        diff: {
          titleA: fileA,
          titleB: fileB,
          addedEndpoints: diff.addedEndpoints.map((e) => e.id),
          removedEndpoints: diff.removedEndpoints.map((e) => e.id),
          modifiedEndpoints: diff.modifiedEndpoints.map((m) => ({
            endpointId: m.id,
            changes: Object.entries(m.changes ?? {}).map(
              ([k, v]) => `${k}: ${(v as { from?: unknown }).from} -> ${(v as { to?: unknown }).to}`
            ),
          })),
        },
        title: `Mantis API Model Diff: ${path.basename(fileA)} vs ${path.basename(fileB)}`,
      });
      if (safeOutPath) {
        await fs.writeFile(safeOutPath, htmlOutput, 'utf-8');
        console.log(`Diff report written to ${options.out}`);
      } else {
        console.log(htmlOutput);
      }
    } else if (options.json) {
      const output = JSON.stringify(diff, null, 2);
      if (safeOutPath) {
        await fs.writeFile(safeOutPath, output, 'utf-8');
        console.log(`Diff report written to ${options.out}`);
      } else {
        console.log(output);
      }
    } else {
      const formatted = formatApiModelDiffTerminal(diff, fileA, fileB);
      if (safeOutPath) {
        await fs.writeFile(safeOutPath, formatted, 'utf-8');
        console.log(`Diff report written to ${options.out}`);
      } else {
        console.log(formatted);
      }
    }

    return 0;
  }

  console.error(
    'Error: Files must either both be valid Mantis ApiModels or both be valid Mantis Reports.'
  );
  return 2;
}

/**
 * Handles Git ref-based comparison (`mantis diff <baseRef> [headRef]` or `--base-model <file>`).
 */
async function handleGitDiff(
  targetA: string | undefined,
  targetB: string | undefined,
  options: DiffCliOptions,
  safeOutPath?: string,
  safeSarifPath?: string
): Promise<number> {
  const cwd = process.cwd();
  const subpath = options.root ? options.root : undefined;

  // 1. Verify base specification
  const baseRef = targetA;
  const headRef = targetB; // optional; defaults to working tree if omitted

  if (!options.baseModel && !baseRef) {
    console.error('Error: Base Git ref or --base-model file must be specified.');
    return 2;
  }

  // 2. Pre-flight Git environment checks if any ref needs Git
  const needsGit = Boolean(baseRef || headRef);
  if (needsGit) {
    const gitCheck = await checkGitInstalled();
    if (!gitCheck.hasGit) {
      console.error(`Git Error: ${gitCheck.error}`);
      return 2;
    }

    const insideRepo = await isGitRepository(cwd);
    if (!insideRepo) {
      console.error(`Git Error: Directory "${cwd}" is not a Git repository.`);
      return 2;
    }

    const isShallow = await isShallowRepository(cwd);
    if (isShallow) {
      console.error(
        'Git Error: Repository is a shallow clone. Deepen your clone (e.g. `git fetch --unshallow`) before running `mantis diff`.'
      );
      return 2;
    }
  }

  // Check working tree dirty status if head is the working tree
  let workingTreeSummary = '';
  if (!headRef) {
    const status = await getWorkingTreeStatus(cwd);
    if (status.isDirty) {
      workingTreeSummary = status.summary;
    }
  }

  // 3. Load or build base model
  let baseModel: ApiModel;
  let baseCleanup: (() => Promise<void>) | undefined;
  let baseLabel: string;

  try {
    if (options.baseModel) {
      baseLabel = path.basename(options.baseModel);
      const raw = await fs.readFile(path.resolve(options.baseModel), 'utf-8');
      const parsed = JSON.parse(raw);
      const validation = validateModel(parsed);
      if (!validation.success || !validation.data) {
        console.error(
          `Error: --base-model file "${options.baseModel}" is not a valid Mantis ApiModel.`
        );
        return 2;
      }
      baseModel = validation.data;
    } else {
      baseLabel = baseRef!;
      try {
        const materialized = await materializeGitRef(cwd, baseRef!, subpath);
        baseCleanup = materialized.cleanup;

        // Verify Express backend detection in extracted directory
        const detection = await detectExpress(materialized.extractedPath);
        if (!detection.detected) {
          console.error(
            `Error: No Express backend detected at base ref "${baseRef}" (subpath: "${subpath ?? '.'}").`
          );
          return 2;
        }

        baseModel = await scanProject(materialized.extractedPath);
        // Normalize base model endpoint provenance filePaths from materialized tempDir to repository relative paths
        const baseExtractedDir = materialized.extractedPath;
        for (const ep of baseModel.endpoints) {
          const resolvedEpPath = path.resolve(cwd, ep.provenance.filePath);
          if (resolvedEpPath.startsWith(baseExtractedDir)) {
            const rel = path.relative(baseExtractedDir, resolvedEpPath);
            ep.provenance.filePath = (subpath ? path.join(subpath, rel) : rel).split(path.sep).join('/');
          }
        }
      } catch (err) {
        console.error(`Error materializing base ref "${baseRef}": ${(err as Error).message}`);
        return 2;
      }
    }
  } finally {
    if (baseCleanup) {
      await baseCleanup();
    }
  }

  // 4. Load or build head model
  let headModel: ApiModel;
  let headCleanup: (() => Promise<void>) | undefined;
  let headLabel: string;

  try {
    if (headRef) {
      headLabel = headRef;
      try {
        const materialized = await materializeGitRef(cwd, headRef, subpath);
        headCleanup = materialized.cleanup;

        const detection = await detectExpress(materialized.extractedPath);
        if (!detection.detected) {
          console.error(
            `Error: No Express backend detected at head ref "${headRef}" (subpath: "${subpath ?? '.'}").`
          );
          return 2;
        }

        headModel = await scanProject(materialized.extractedPath);
        // Normalize head model endpoint provenance filePaths from materialized tempDir to repository relative paths
        const headExtractedDir = materialized.extractedPath;
        for (const ep of headModel.endpoints) {
          const resolvedEpPath = path.resolve(cwd, ep.provenance.filePath);
          if (resolvedEpPath.startsWith(headExtractedDir)) {
            const rel = path.relative(headExtractedDir, resolvedEpPath);
            ep.provenance.filePath = (subpath ? path.join(subpath, rel) : rel).split(path.sep).join('/');
          }
        }
      } catch (err) {
        console.error(`Error materializing head ref "${headRef}": ${(err as Error).message}`);
        return 2;
      }
    } else {
      headLabel = workingTreeSummary ? 'working tree (dirty)' : 'working tree';
      const scanDir = subpath ? path.resolve(cwd, subpath) : cwd;

      const detection = await detectExpress(scanDir);
      if (!detection.detected) {
        console.error(
          `Error: No Express backend detected at working tree (subpath: "${subpath ?? '.'}").`
        );
        return 2;
      }

      headModel = await scanProject(scanDir);
    }
  } finally {
    if (headCleanup) {
      await headCleanup();
    }
  }

  // 5. Compute API Model Diff using the core engine
  const diff: ApiModelDiff = diffModels(baseModel, headModel);

  // 6. Format and output
  let formattedOutput: string;
  if (options.json) {
    formattedOutput = JSON.stringify(diff, null, 2);
  } else if (options.markdown) {
    formattedOutput = formatGitDiffMarkdown(diff, baseLabel, headLabel);
  } else {
    formattedOutput = formatGitDiffTerminal(diff, baseLabel, headLabel);
  }

  if (safeOutPath) {
    await fs.writeFile(safeOutPath, formattedOutput, 'utf-8');
    if (!options.json && !options.markdown) {
      console.log(`Diff report written to ${options.out}`);
    }
  } else {
    console.log(formattedOutput);
  }

  // Write SARIF report if requested
  if (safeSarifPath) {
    const resolvedRoot = options.root ? path.resolve(cwd, options.root) : cwd;
    const sarifLog = generateSarifFromDiff(diff, { projectRoot: resolvedRoot });
    await fs.writeFile(safeSarifPath, JSON.stringify(sarifLog, null, 2), 'utf-8');
  }

  // 7. Check --fail-on conditions
  if (options.failOn) {
    const failThreshold = options.failOn.toLowerCase();
    const hasBreaking = diff.summary.breaking > 0;
    const hasSecurity = diff.summary.security > 0;
    const hasReliability = diff.summary.reliability > 0;
    const hasAnyRisk = diff.riskFlags.length > 0;

    if (failThreshold === 'breaking' && hasBreaking) {
      return 1;
    }
    if (failThreshold === 'security' && hasSecurity) {
      return 1;
    }
    if (failThreshold === 'reliability' && hasReliability) {
      return 1;
    }
    if (failThreshold === 'error') {
      const hasErrors = diff.riskFlags.some((r) => r.severity === 'error');
      if (hasErrors) return 1;
    }
    if (failThreshold === 'warning') {
      const hasWarningsOrErrors = diff.riskFlags.some(
        (r) => r.severity === 'warning' || r.severity === 'error'
      );
      if (hasWarningsOrErrors) return 1;
    }
    if (failThreshold === 'any' && hasAnyRisk) {
      return 1;
    }
  }

  return 0;
}
