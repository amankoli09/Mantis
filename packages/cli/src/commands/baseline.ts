import path from 'node:path';
import { promises as fs } from 'node:fs';
import { scanProjectWithAdapter } from '../framework.js';
import {
  type RunnerConfig,
  type AllowedEffect,
  type Baseline,
  type BaselineFindingEntry,
  type BaselineDiagnosticEntry,
  runTests,
  computeFindingFingerprint,
  computeDiagnosticFingerprint,
  normalizeRelativeFilePath,
  serializeDeterministicBaseline,
  parseBaseline,
  readBoundedFile,
  BASELINE_FILE_BYTES,
  InputFileTooLargeError,
} from '@mantis/core';
import {
  loadConfig,
  validateBaseUrl,
  assertHostResolvesToLocal,
  resolveSafeOutputPath,
  createTestRunner,
  ensureServerRunning,
} from '@mantis/runner';

export interface BaselineCreateOptions {
  config?: string;
  baseUrl?: string;
  out?: string;
  minConfidence?: 'low' | 'medium' | 'high';
  allowWrite?: boolean;
  allowDestructive?: boolean;
  allowRemote?: boolean;
  yes?: boolean;
}

export interface BaselinePruneOptions {
  config?: string;
  baseUrl?: string;
  file?: string;
  minConfidence?: 'low' | 'medium' | 'high';
  allowWrite?: boolean;
  allowDestructive?: boolean;
  allowRemote?: boolean;
  yes?: boolean;
}

/**
 * Resolves configuration for baseline commands.
 */
async function resolveBaselineConfig(
  resolvedTarget: string,
  options: { config?: string; baseUrl?: string; allowWrite?: boolean; allowDestructive?: boolean; allowRemote?: boolean },
): Promise<RunnerConfig | undefined> {
  const configCandidate = options.config ?? 'mantis.config.json';
  let candidatePath = path.resolve(configCandidate);

  let hasConfigFile = false;
  try {
    await fs.access(candidatePath);
    hasConfigFile = true;
  } catch {
    if (!options.config && resolvedTarget) {
      const targetConfig = path.resolve(resolvedTarget, 'mantis.config.json');
      try {
        await fs.access(targetConfig);
        candidatePath = targetConfig;
        hasConfigFile = true;
      } catch {
        hasConfigFile = false;
      }
    }
  }

  let config: RunnerConfig | undefined;
  if (hasConfigFile) {
    try {
      config = await loadConfig(candidatePath);
    } catch (err) {
      console.error(`Error loading configuration: ${(err as Error).message}`);
      return undefined;
    }
  } else if (options.baseUrl) {
    config = {
      baseUrl: options.baseUrl,
      allowedEffects: ['read'],
      skip: [],
      pathParamSamples: {},
      limits: {
        timeoutMs: 5000,
        maxResponseBytes: 1048576,
        maxRequests: 50,
        concurrency: 5,
        retries: 0,
        maxConsecutiveFailures: 3,
      },
      allowRemote: false,
      followRedirects: false,
      probePaths: [],
      suppressions: [],
      public: [],
    };
  }

  if (config) {
    if (options.baseUrl) {
      config.baseUrl = options.baseUrl;
    }
    if (options.allowRemote !== undefined) {
      config.allowRemote = options.allowRemote;
    }
    const effects = new Set<AllowedEffect>(config.allowedEffects);
    if (options.allowWrite) effects.add('write');
    if (options.allowDestructive) effects.add('destructive');
    config.allowedEffects = Array.from(effects);
  }

  return config;
}

/**
 * Executes `mantis baseline create [path]`
 */
export async function baselineCreateCommand(
  targetPath?: string,
  options: BaselineCreateOptions = {},
): Promise<number> {
  const resolvedTarget = path.resolve(targetPath ?? '.');

  const safeOutFile = options.out
    ? resolveSafeOutputPath(options.out)
    : path.join(resolvedTarget, '.mantis', 'baseline.json');

  // 1. Scan target codebase
  let model;
  try {
    model = await scanProjectWithAdapter(resolvedTarget);
  } catch (err) {
    console.error(`Error scanning target: ${(err as Error).message}`);
    return 2;
  }

  const diagnosticEntries: BaselineDiagnosticEntry[] = model.diagnostics.map((d) => ({
    fingerprint: computeDiagnosticFingerprint(d, resolvedTarget),
    code: d.code,
    message: d.message,
    file: normalizeRelativeFilePath(d.file, resolvedTarget) || undefined,
  }));

  // 2. Resolve config and run live tests if baseUrl is available
  const findingEntries: BaselineFindingEntry[] = [];
  const config = await resolveBaselineConfig(resolvedTarget, options);

  if (config?.baseUrl) {
    try {
      const parsedUrl = validateBaseUrl(config.baseUrl, config.allowRemote);
      if (!config.allowRemote) {
        await assertHostResolvesToLocal(parsedUrl.hostname);
      }
    } catch (err) {
      console.error(`Host Guard Error: ${(err as Error).message}`);
      return 2;
    }

    let managedServer;
    try {
      managedServer = await ensureServerRunning({
        projectRoot: resolvedTarget,
        baseUrl: config.baseUrl,
        framework: model.project?.framework,
        autoStart: config.server?.autoStart,
        command: config.server?.command,
        cwd: config.server?.cwd,
        env: config.server?.env,
        readyPath: config.server?.readyPath,
        timeoutMs: config.server?.timeoutMs,
      });
      const runner = createTestRunner(config);
      const minConfidence = options.minConfidence ?? 'medium';
      const report = await runTests({ model, config, runner, minConfidence });

      for (const f of report.findings) {
        findingEntries.push({
          fingerprint: computeFindingFingerprint(f),
          ruleId: f.ruleId,
          endpointId: f.endpointId,
          message: f.message,
          file: normalizeRelativeFilePath(f.source.file, resolvedTarget) || undefined,
        });
      }
    } catch (err) {
      console.error(`Error running tests during baseline creation: ${(err as Error).message}`);
      return 2;
    } finally {
      await managedServer?.stop();
    }
  }

  // 3. Assemble and serialize baseline deterministically
  const baseline: Baseline = {
    version: 1,
    findings: findingEntries,
    diagnostics: diagnosticEntries,
  };

  const serialized = serializeDeterministicBaseline(baseline);

  try {
    await fs.mkdir(path.dirname(safeOutFile), { recursive: true });
    await fs.writeFile(safeOutFile, serialized, 'utf8');
  } catch (err) {
    console.error(`Failed to write baseline file "${safeOutFile}": ${(err as Error).message}`);
    return 2;
  }

  const displayPath = path.relative(process.cwd(), safeOutFile) || safeOutFile;
  console.log(
    `Created baseline with ${baseline.findings.length} finding(s) and ${baseline.diagnostics.length} diagnostic(s) at ${displayPath}`,
  );
  return 0;
}

/**
 * Executes `mantis baseline prune [path]`
 */
export async function baselinePruneCommand(
  targetPath?: string,
  options: BaselinePruneOptions = {},
): Promise<number> {
  const resolvedTarget = path.resolve(targetPath ?? '.');
  const baselineFile = options.file
    ? resolveSafeOutputPath(options.file)
    : path.join(resolvedTarget, '.mantis', 'baseline.json');

  let rawContent: string;
  try {
    rawContent = await readBoundedFile(baselineFile, 'baseline', BASELINE_FILE_BYTES);
  } catch (error) {
    if (error instanceof InputFileTooLargeError) {
      console.error(`Error: ${error.message}`);
      return 2;
    }
    console.error(
      `Error: Baseline file not found at "${baselineFile}". Run "mantis baseline create" first.`,
    );
    return 2;
  }

  let baseline: Baseline;
  try {
    baseline = parseBaseline(rawContent);
  } catch (err) {
    console.error(`Error reading baseline: ${(err as Error).message}`);
    return 2;
  }

  // 1. Scan codebase for current diagnostics
  let model;
  try {
    model = await scanProjectWithAdapter(resolvedTarget);
  } catch (err) {
    console.error(`Error scanning target: ${(err as Error).message}`);
    return 2;
  }

  const currentDiagFps = new Set(
    model.diagnostics.map((d) => computeDiagnosticFingerprint(d, resolvedTarget)),
  );

  // 2. Run tests if baseUrl is available to get current findings
  const currentFindingFps = new Set<string>();
  const config = await resolveBaselineConfig(resolvedTarget, options);

  if (config?.baseUrl) {
    let managedServer;
    try {
      const parsedUrl = validateBaseUrl(config.baseUrl, config.allowRemote);
      if (!config.allowRemote) {
        await assertHostResolvesToLocal(parsedUrl.hostname);
      }
      managedServer = await ensureServerRunning({
        projectRoot: resolvedTarget,
        baseUrl: config.baseUrl,
        framework: model.project?.framework,
        autoStart: config.server?.autoStart,
        command: config.server?.command,
        cwd: config.server?.cwd,
        env: config.server?.env,
        readyPath: config.server?.readyPath,
        timeoutMs: config.server?.timeoutMs,
      });
      const runner = createTestRunner(config);
      const minConfidence = options.minConfidence ?? 'medium';
      const report = await runTests({ model, config, runner, minConfidence });

      for (const f of report.findings) {
        currentFindingFps.add(computeFindingFingerprint(f));
      }
    } catch (err) {
      console.error(`Error running tests during baseline prune: ${(err as Error).message}`);
      return 2;
    } finally {
      await managedServer?.stop();
    }
  }

  // 3. Filter baseline entries: keep only those still present in current execution
  // Only prune findings if tests actually executed (i.e. config.baseUrl was available)
  const remainingFindings = config?.baseUrl
    ? baseline.findings.filter((f) => currentFindingFps.has(f.fingerprint))
    : baseline.findings;
  const staleFindingsCount = baseline.findings.length - remainingFindings.length;

  const remainingDiagnostics = baseline.diagnostics.filter((d) =>
    currentDiagFps.has(d.fingerprint),
  );
  const staleDiagnosticsCount = baseline.diagnostics.length - remainingDiagnostics.length;

  if (staleFindingsCount === 0 && staleDiagnosticsCount === 0) {
    console.log(`No stale entries found in ${path.relative(process.cwd(), baselineFile) || baselineFile}.`);
    return 0;
  }

  const updatedBaseline: Baseline = {
    version: 1,
    findings: remainingFindings,
    diagnostics: remainingDiagnostics,
  };

  const serialized = serializeDeterministicBaseline(updatedBaseline);
  await fs.writeFile(baselineFile, serialized, 'utf8');

  const displayPath = path.relative(process.cwd(), baselineFile) || baselineFile;
  console.log(
    `Pruned ${staleFindingsCount} stale finding(s) and ${staleDiagnosticsCount} stale diagnostic(s) from ${displayPath} (${remainingFindings.length} finding(s) retained).`,
  );
  return 0;
}
