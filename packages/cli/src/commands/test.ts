import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { promises as fs } from 'node:fs';
import { scanProject } from '@mantis/adapter-express';
import {
  type RunnerConfig,
  type AllowedEffect,
  type Report,
  type Session,
  type Baseline,
  planTests,
  runTests,
  filterFindings,
  parseBaseline,
} from '@mantis/core';
import {
  loadConfig,
  validateBaseUrl,
  assertHostResolvesToLocal,
  resolveSafeOutputPath,
  createTestRunner,
  saveSession,
} from '@mantis/runner';
import { formatTestTerminal, formatTestBanner } from '../ui/formatters.js';
import { generateHtmlReport } from '../ui/html-report.js';

export interface TestCliOptions {
  config?: string;
  baseUrl?: string;
  dryRun?: boolean;
  allowWrite?: boolean;
  allowDestructive?: boolean;
  allowRemote?: boolean;
  yes?: boolean;
  json?: boolean;
  html?: boolean;
  out?: string;
  failOn?: 'error' | 'warning' | 'info';
  minConfidence?: 'low' | 'medium' | 'high';
  noBaseline?: boolean;
  baseline?: string;
}

async function promptDestructiveConfirmation(): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(
      'WARNING: Destructive requests may permanently alter or remove data. Proceed? (yes/no): ',
      (answer) => {
        rl.close();
        const trimmed = answer.trim().toLowerCase();
        resolve(trimmed === 'yes' || trimmed === 'y');
      },
    );
  });
}

/**
 * Executes the `mantis test [path]` command.
 */
export async function testCommand(
  targetPath?: string,
  options: TestCliOptions = {},
): Promise<number> {
  const resolvedTarget = path.resolve(targetPath ?? '.');

  // 1. Resolve / Load configuration
  let config: RunnerConfig;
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

  if (hasConfigFile) {
    try {
      config = await loadConfig(candidatePath);
    } catch (err) {
      console.error(`Error loading configuration: ${(err as Error).message}`);
      return 2;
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
      },
      allowRemote: false,
      followRedirects: false,
      probePaths: [],
      suppressions: [],
      public: [],
    };
  } else {
    console.error(
      'Error: No configuration found. Run "mantis init" to create mantis.config.json or specify --base-url <url>.',
    );
    return 2;
  }

  // 2. Apply CLI overrides
  if (options.baseUrl) {
    config.baseUrl = options.baseUrl;
  }
  if (options.allowRemote !== undefined) {
    config.allowRemote = options.allowRemote;
  }

  // Safety check: allowedEffects containing 'destructive' in config without CLI flag is refused
  if (config.allowedEffects.includes('destructive') && !options.allowDestructive) {
    console.error(
      'Error: Refusing execution. Configuration specifies allowedEffects containing "destructive", but --allow-destructive CLI flag was not provided.',
    );
    return 2;
  }

  const effects = new Set<AllowedEffect>(config.allowedEffects);
  if (options.allowWrite) {
    effects.add('write');
  }
  if (options.allowDestructive) {
    effects.add('destructive');
  }
  config.allowedEffects = Array.from(effects);

  // Safety check: safe output path
  let safeOutPath: string | undefined;
  if (options.out) {
    try {
      safeOutPath = resolveSafeOutputPath(options.out);
    } catch (err) {
      console.error(`Safety Error: ${(err as Error).message}`);
      return 2;
    }
  }

  // 3. Safety Check: Host Guard
  try {
    const parsedUrl = validateBaseUrl(config.baseUrl, config.allowRemote);
    if (!config.allowRemote) {
      await assertHostResolvesToLocal(parsedUrl.hostname);
    }
  } catch (err) {
    console.error(`Host Guard Error: ${(err as Error).message}`);
    return 2;
  }

  // 4. Safety Check: Destructive confirmation
  if (config.allowedEffects.includes('destructive')) {
    const isTty = process.stdout.isTTY ?? false;
    if (!options.yes) {
      if (!isTty) {
        console.error(
          'Error: --allow-destructive in a non-interactive shell requires --yes to confirm execution.',
        );
        return 2;
      }
      const confirmed = await promptDestructiveConfirmation();
      if (!confirmed) {
        console.log('Execution cancelled by user.');
        return 2;
      }
    }
  }

  // 5. Scan project to produce ApiModel
  let model;
  try {
    model = await scanProject(resolvedTarget);
  } catch (err) {
    console.error(`Error scanning target: ${(err as Error).message}`);
    return 2;
  }

  // 6. Plan tests
  const testCases = planTests(model, config);
  const plannedCount = testCases.filter((tc) => !tc.skip).length;
  const skippedCount = testCases.filter((tc) => tc.skip).length;

  const banner = {
    targetUrl: config.baseUrl,
    allowedEffects: config.allowedEffects,
    planned: plannedCount,
    skipped: skippedCount,
  };

  // 7. Dry-Run Mode (0 HTTP requests sent)
  if (options.dryRun) {
    if (options.json) {
      const output = JSON.stringify({ banner, testCases }, null, 2);
      if (options.out) {
        await fs.writeFile(safeOutPath!, output, 'utf-8');
      } else {
        console.log(output);
      }
      return 0;
    }

    console.log(formatTestBanner(banner));
    console.log('\nDry-run mode: planned test cases (0 network requests executed):');
    for (const tc of testCases) {
      const prefix = tc.skip ? '[SKIP]' : '[PLAN]';
      const reason = tc.skip ? ` (${tc.skip.code})` : '';
      console.log(`  ${prefix} ${tc.id}${reason}`);
    }
    return 0;
  }

  // 8. Live Execution
  const runner = createTestRunner(config);
  const minConfidence = options.minConfidence ?? 'medium';
  const report: Report = await runTests({ model, config, runner, minConfidence });

  // 9. Load baseline and filter findings (unless --no-baseline is specified)
  let baseline: Baseline | undefined;
  const isBaselineDisabled = options.noBaseline === true || (options.baseline as unknown) === false;
  if (!isBaselineDisabled) {
    const customPath = typeof options.baseline === 'string' ? options.baseline : undefined;
    const baselineCandidate = customPath
      ? resolveSafeOutputPath(customPath)
      : path.join(resolvedTarget, '.mantis', 'baseline.json');
    try {
      const rawBaseline = await fs.readFile(baselineCandidate, 'utf8');
      baseline = parseBaseline(rawBaseline);
    } catch {
      // Baseline does not exist or is unreadable; proceed with no baseline
    }
  }

  const filterResult = filterFindings(
    report.findings,
    isBaselineDisabled ? undefined : baseline,
    config.suppressions ?? [],
    config.public ?? [],
  );

  const activeFindings = filterResult.activeFindings;
  const baselinedFindings = filterResult.baselinedFindings;
  const suppressedFindings = filterResult.suppressedFindings;
  const staleBaselineEntries = isBaselineDisabled ? [] : filterResult.staleBaselineEntries;

  const filteredReport: Report = {
    ...report,
    findings: activeFindings,
  };

  // 10. Save session recording
  const session: Session = {
    meta: {
      sessionId: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      durationMs: report.meta?.durationMs ?? 0,
      targetBaseUrl: config.baseUrl,
      toolVersion: '0.1.0',
    },
    config,
    requests: report.results
      .filter((r) => r.status !== 'skipped')
      .map((r) => ({
        endpointId: r.endpointId,
        request: r.request,
        response: r.response,
        error: r.error ? { kind: 'other', message: r.error } : undefined,
        durationMs: 0,
      })),
    skips: report.results
      .filter((r) => r.status === 'skipped' && r.skipReason)
      .map((r) => r.skipReason!),
  };

  try {
    await saveSession(session, '.mantis/sessions');
  } catch {
    // Non-fatal if session saving fails
  }

  // 11. Print / Write Report Output
  if (options.html) {
    const htmlOutput = generateHtmlReport({ report: filteredReport, model });
    if (options.out) {
      await fs.writeFile(safeOutPath!, htmlOutput, 'utf-8');
      console.log(`Report written to ${options.out}`);
    } else {
      console.log(htmlOutput);
    }
  } else if (options.json) {
    const jsonOutput = JSON.stringify(filteredReport, null, 2);
    if (options.out) {
      await fs.writeFile(safeOutPath!, jsonOutput, 'utf-8');
      console.log(`Report written to ${options.out}`);
    } else {
      console.log(jsonOutput);
    }
  } else {
    let formatted = formatTestTerminal(filteredReport, banner);
    const extraLines: string[] = [];

    if (baselinedFindings.length > 0) {
      extraLines.push(
        `\nℹ ${baselinedFindings.length} finding(s) suppressed by baseline (run with --no-baseline to report all).`,
      );
    }
    if (suppressedFindings.length > 0) {
      extraLines.push(`ℹ ${suppressedFindings.length} finding(s) suppressed by configuration.`);
    }
    if (staleBaselineEntries.length > 0) {
      extraLines.push(
        `\n⚠ Stale baseline entries (${staleBaselineEntries.length} fixed, remove from baseline):`,
      );
      for (const stale of staleBaselineEntries) {
        extraLines.push(`    - [${stale.ruleId}] ${stale.endpointId}`);
      }
      extraLines.push(`  Run "mantis baseline prune" to update .mantis/baseline.json.`);
    }

    if (extraLines.length > 0) {
      formatted += '\n' + extraLines.join('\n');
    }

    if (options.out) {
      await fs.writeFile(safeOutPath!, formatted, 'utf-8');
      console.log(`Report written to ${options.out}`);
    } else {
      console.log(formatted);
    }
  }

  // 12. Exit code evaluation
  const hasActiveBaseline = baseline !== undefined && !isBaselineDisabled;
  const failOn = options.failOn;
  if (failOn) {
    const severities =
      failOn === 'info'
        ? ['info', 'warning', 'error']
        : failOn === 'warning'
          ? ['warning', 'error']
          : ['error'];
    const hasThresholdFindings = activeFindings.some((f) => severities.includes(f.severity));
    if (hasActiveBaseline) {
      return hasThresholdFindings ? 1 : 0;
    }
    return hasThresholdFindings || report.summary.failed > 0 ? 1 : 0;
  }

  if (hasActiveBaseline) {
    return activeFindings.length > 0 ? 1 : 0;
  }

  return report.summary.failed > 0 || activeFindings.length > 0 ? 1 : 0;
}
