import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { promises as fs } from 'node:fs';
import { scanProjectWithAdapter, parseAdapterName } from '../framework.js';
import {
  type RunnerConfig,
  type AllowedEffect,
  type Report,
  type Session,
  type Baseline,
  type RequestPlan,
  type ExecutionResult,
  generateSarifFromReport,
  planTests,
  runTests,
  filterFindings,
  parseBaseline,
  loadAllPins,
  savePin,
  findMatchingEndpoint,
  checkPinSafety,
  evaluatePinReplay,
  formatPinsTerminal,
  formatPinsJson,
  computePinSummary,
  type PinReplayResult,
  type RegressionPin,
} from '@mantis/core';
import {
  loadConfig,
  validateBaseUrl,
  assertHostResolvesToLocal,
  preflightCheck,
  resolveSafeOutputPath,
  createTestRunner,
  ensureServerRunning,
  type ManagedServer,
  saveSession,
  executeRequest,
  redactExecutionResult,
} from '@mantis/runner';
import { formatTestTerminal, formatTestBanner } from '../ui/formatters.js';
import { generateHtmlReport } from '../ui/html-report.js';
import { loadSpecModel } from '../spec-project.js';
import { redactHeaders, redactSecretValue } from '@mantis/runner';
import { redactBinaryRequest } from '@mantis/core';

export interface TestCliOptions {
  spec?: string;
  adapter?: string;
  /** Restrict interactive runs to local, read-only requests regardless of config. */
  safeInteractive?: boolean;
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
  sarif?: string;
  failOn?: 'error' | 'warning' | 'info';
  minConfidence?: 'low' | 'medium' | 'high';
  noBaseline?: boolean;
  baseline?: string;
  pins?: boolean;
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
  if (options.spec && options.adapter) {
    console.error('Error: Choose either --spec or --adapter.');
    return 2;
  }
  // 0. Safety check: safe output and sarif paths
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

  const resolvedTarget = options.spec ? path.dirname(path.resolve(options.spec)) : path.resolve(targetPath ?? '.');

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
        maxConsecutiveFailures: 3,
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

  if (options.safeInteractive) {
    config.allowedEffects = ['read'];
    config.allowRemote = false;
  }

  // Safety check: allowedEffects containing 'destructive' in config without CLI flag is refused
  if (config.allowedEffects.includes('destructive') && !options.allowDestructive) {
    console.error(
      'Error: Refusing execution. Configuration specifies allowedEffects containing "destructive", but --allow-destructive CLI flag was not provided.',
    );
    return 2;
  }

  const effects = new Set<AllowedEffect>(config.allowedEffects);
  if (options.allowWrite && !options.safeInteractive) {
    effects.add('write');
  }
  if (options.allowDestructive && !options.safeInteractive) {
    effects.add('destructive');
  }
  config.allowedEffects = Array.from(effects);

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
    model = options.spec ? await loadSpecModel(options.spec) : await scanProjectWithAdapter(resolvedTarget, options.adapter ? parseAdapterName(options.adapter) : undefined);
  } catch (err) {
    console.error(`Error scanning target: ${(err as Error).message}`);
    return 2;
  }

  // 5a. Auto-start the target server when nothing is listening (0 network requests during --dry-run)
  let managedServer: ManagedServer | undefined;
  if (!options.dryRun) {
    try {
      managedServer = await ensureServerRunning({
        projectRoot: resolvedTarget,
        baseUrl: config.baseUrl,
        framework: model.project?.framework,
        autoStart: options.spec ? false : config.server?.autoStart,
        command: config.server?.command,
        cwd: config.server?.cwd,
        env: config.server?.env,
        readyPath: config.server?.readyPath,
        timeoutMs: config.server?.timeoutMs,
      });
    } catch (err) {
      console.error(`\nTarget Unreachable: Could not connect to baseUrl "${config.baseUrl}".`);
      console.error(`Details: ${(err as Error).message}`);
      console.error(
        'Likely causes: The backend server is not running, listening on a different port, or blocked by local firewall.',
      );
      console.error('Hint: Start your server, verify the port, then rerun "mantis test".\n');
      return 2;
    }
    if (managedServer.started) {
      const message = `Started target server (${managedServer.command ?? 'auto-detected'}) at ${config.baseUrl}`;
      if (options.json) {
        console.error(message);
      } else {
        console.log(message);
      }
    }

    const preflight = await preflightCheck(
      config.baseUrl,
      config.limits?.timeoutMs ? Math.min(1500, config.limits.timeoutMs) : 1500,
      { allowRemote: config.allowRemote },
    );
    if (!preflight.ok) {
      await managedServer.stop();
      console.error(`\nTarget Unreachable: Could not connect to baseUrl "${config.baseUrl}".`);
      console.error(`Details: ${preflight.error}`);
      console.error(
        'Likely causes: The backend server is not running, listening on a different port, or blocked by local firewall.',
      );
      console.error('Hint: Start your server, verify the port, then rerun "mantis test".\n');
      return 2;
    }
  }

  // 5b. Regression Pins Replay Mode (--pins)
  if (options.pins) {
    let pins: RegressionPin[];
    try {
      pins = await loadAllPins(resolvedTarget);
    } catch (err) {
      await managedServer?.stop();
      throw err;
    }
    if (pins.length === 0) {
      await managedServer?.stop();
      console.log('No regression pins found in .mantis/pins/.\nRun "mantis pin <finding-id>" to pin a finding.');
      return 0;
    }

    const allowWrite = Boolean(options.allowWrite || config.allowedEffects.includes('write'));
    const allowDestructive = Boolean(options.allowDestructive || config.allowedEffects.includes('destructive'));

    if (options.dryRun) {
      const plannedReplays = pins.map((pin: RegressionPin) => {
        const matched = findMatchingEndpoint(pin, model);
        if (!matched) {
          return { pin: pin.fingerprint, endpointId: pin.endpointId, status: 'changed (endpoint missing)' };
        }
        const safety = checkPinSafety(matched, { allowWrite, allowDestructive });
        if (!safety.allowed) {
          return { pin: pin.fingerprint, endpointId: pin.endpointId, status: `skipped (${safety.skipReason})` };
        }
        return {
          pin: pin.fingerprint,
          endpointId: pin.endpointId,
          status: 'planned',
          method: pin.request.method,
          path: pin.request.path,
        };
      });

      if (options.json) {
        const output = JSON.stringify({ dryRun: true, pins: plannedReplays }, null, 2);
        if (options.out) {
          await fs.writeFile(safeOutPath!, output, 'utf-8');
        } else {
          console.log(output);
        }
      } else {
        console.log(`\n📌 Mantis Regression Pins — Dry Run (${pins.length} pins)\n`);
        for (const p of plannedReplays) {
          console.log(`  - [${p.pin}] ${p.endpointId}: ${p.status}`);
        }
        console.log('\nDry run complete: 0 HTTP requests sent.');
      }
      return 0;
    }

    const pinResults: PinReplayResult[] = [];
    const recordedRequests: ExecutionResult[] = [];

    try {
      for (const pin of pins) {
        const matchedEndpoint = findMatchingEndpoint(pin, model);
        if (!matchedEndpoint) {
          pinResults.push(evaluatePinReplay(pin, model));
          continue;
        }

        const safety = checkPinSafety(matchedEndpoint, { allowWrite, allowDestructive });
        if (!safety.allowed) {
          pinResults.push(evaluatePinReplay(pin, model, undefined, { allowWrite, allowDestructive }));
          continue;
        }

        // Replay HTTP request
        const normalizedPath = pin.request.path.startsWith('/') ? pin.request.path : `/${pin.request.path}`;
        const urlObj = new URL(`${config.baseUrl.replace(/\/$/, '')}${normalizedPath}`);
        if (pin.request.query) {
          for (const [k, v] of Object.entries(pin.request.query)) {
            if (v !== undefined && v !== null) {
              urlObj.searchParams.set(k, String(v));
            }
          }
        }
        const url = urlObj.toString();
        const planBody =
          typeof pin.request.body === 'string'
            ? pin.request.body
            : pin.request.body !== undefined && pin.request.body !== null
              ? JSON.stringify(pin.request.body)
              : undefined;

        const plan: RequestPlan = {
          endpointId: pin.endpointId,
          method: pin.request.method,
          url,
          headers: pin.request.headers,
          body: planBody,
          effect: matchedEndpoint.effect,
        };

        const rawResult = await executeRequest({
          plan,
          limits: config.limits,
          followRedirects: config.followRedirects,
          allowRemote: config.allowRemote,
        });

        const redacted = redactExecutionResult(rawResult, config.auth?.value, config.auth?.header);
        recordedRequests.push(redacted);

        const replayResult = evaluatePinReplay(pin, model, redacted, { allowWrite, allowDestructive });
        pinResults.push(replayResult);

        // If state is fixed and wasn't previously fixed, update pin file
        if (replayResult.state === 'fixed' && pin.lastKnownState !== 'fixed') {
          pin.lastKnownState = 'fixed';
          await savePin(resolvedTarget, pin);
        }
      }
    } finally {
      await managedServer?.stop();
    }

    // Save session
    const session: Session = {
      meta: {
        sessionId: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        durationMs: 0,
        targetBaseUrl: config.baseUrl,
        toolVersion: '0.1.0',
      },
      config,
      requests: recordedRequests,
      skips: [],
    };
    try {
      await saveSession(session, path.join(resolvedTarget, '.mantis/sessions'));
    } catch {
      // non-fatal
    }

    // Output formatting
    if (options.json) {
      const jsonOut = formatPinsJson(pinResults);
      if (options.out) {
        await fs.writeFile(safeOutPath!, jsonOut, 'utf-8');
        console.log(`Report written to ${options.out}`);
      } else {
        console.log(jsonOut);
      }
    } else {
      const termOut = formatPinsTerminal(pinResults);
      if (options.out) {
        await fs.writeFile(safeOutPath!, termOut, 'utf-8');
        console.log(`Report written to ${options.out}`);
      } else {
        console.log(termOut);
      }
    }

    const summary = computePinSummary(pinResults);
    if (summary.regressed > 0) {
      return 1;
    }
    if (options.failOn && summary.stillFailing > 0) {
      return 1;
    }
    return 0;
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
    if (safeSarifPath) {
      const dryReport: Report = {
        reportVersion: '1.0.0',
        results: [],
        findings: [],
        summary: {
          total: plannedCount,
          passed: plannedCount,
          failed: 0,
          skipped: skippedCount,
          notRun: 0,
        },
        meta: {
          generatedAt: new Date().toISOString(),
          durationMs: 0,
        },
      };
      const sarifLog = generateSarifFromReport(dryReport, { projectRoot: resolvedTarget });
      await fs.writeFile(safeSarifPath, JSON.stringify(sarifLog, null, 2), 'utf-8');
      if (!options.json) {
        console.log(`SARIF 2.1.0 report written to ${options.sarif}`);
      }
    }

    if (options.json) {
      const safeCases = testCases.map(tc => ({ ...tc, request: { ...redactBinaryRequest(tc.request),
        headers: redactHeaders(tc.request.headers, config.auth?.header ? [config.auth.header] : []),
        url: redactSecretValue(tc.request.url, config.auth?.value),
        ...(tc.request.body && !tc.request.bodyEncoding ? { body: redactSecretValue(tc.request.body, config.auth?.value) } : {}),
      } }));
      const output = JSON.stringify({ banner, testCases: safeCases }, null, 2);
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

  let report: Report;
  try {
    report = await runTests({ model, config, runner, minConfidence });
  } finally {
    await managedServer?.stop();
  }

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
        error: r.error,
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

  // 11. Write SARIF report if requested
  if (safeSarifPath) {
    const sarifLog = generateSarifFromReport(filteredReport, { projectRoot: resolvedTarget });
    await fs.writeFile(safeSarifPath, JSON.stringify(sarifLog, null, 2), 'utf-8');
    if (!options.json && !options.html) {
      console.log(`SARIF 2.1.0 report written to ${options.sarif}`);
    }
  }

  // 12. Print / Write Report Output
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

    const respondedTests = report.results.filter((r) => r.response);
    if (
      respondedTests.length > 0 &&
      respondedTests.every((r) => r.response!.status === 404 || r.response!.status === 405)
    ) {
      extraLines.push(
        '\n⚠ Warning: All endpoints returned 404/405. Check that baseUrl includes your application mount prefix or base path (e.g. /api/v1).',
      );
    }

    if (report.meta?.circuitBreaker?.tripped) {
      extraLines.push(
        `\n⚠ Circuit breaker tripped after ${report.meta.circuitBreaker.consecutiveFailures} consecutive network failures.`,
      );
      if (report.meta.circuitBreaker.lastResponsiveRequest) {
        extraLines.push(
          `  Last responsive request: ${report.meta.circuitBreaker.lastResponsiveRequest.method} ${report.meta.circuitBreaker.lastResponsiveRequest.url}`,
        );
      }
      if (report.meta.circuitBreaker.firstFailingRequest) {
        extraLines.push(
          `  First failing request:    ${report.meta.circuitBreaker.firstFailingRequest.method} ${report.meta.circuitBreaker.firstFailingRequest.url}`,
        );
      }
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
  if (report.meta?.circuitBreaker?.tripped) {
    return 2;
  }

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
