import path from 'node:path';
import manifest from '../package.json' with { type: 'json' };
import { Command } from 'commander';
import { setNoColor } from './ui/color.js';
import { scanCommand } from './commands/scan.js';
import { testCommand } from './commands/test.js';
import { reportCommand } from './commands/report.js';
import { diffCommand } from './commands/diff.js';
import { initCommand } from './commands/init.js';
import { baselineCreateCommand, baselinePruneCommand } from './commands/baseline.js';
import { auditCommand } from './commands/audit.js';
import { exportCommand } from './commands/export.js';
import { checkSpecCommand } from './commands/check-spec.js';
import { pinCommand } from './commands/pin.js';
import { bundleCommand } from './commands/bundle.js';
import { actionReportCommand } from './commands/action-report.js';
import { detectProjectFramework, parseAdapterName, MIXED_FRAMEWORK_MESSAGE, NO_FRAMEWORK_MESSAGE } from './framework.js';
import { importRoutesCommand } from './commands/import-routes.js';

export function createCli(): Command {
  const program = new Command();

  program
    .command('import-routes')
    .description('Convert a runtime route inventory to an OpenAPI file')
    .argument('<file>', 'JSON route inventory')
    .requiredOption('--format <format>', 'Inventory format, laravel or generic')
    .requiredOption('--out <file>', 'New OpenAPI output file')
    .action(async (file: string, options: { format: string; out: string }) => {
      process.exitCode = await importRoutesCommand(file, options.format, options.out);
    });

  program
    .name('mantis')
    .description(
      'Mantis — Evidence-backed API Model extractor and safety-first runtime test engine',
    )
    .version(manifest.version)
    .option('--no-color', 'Disable colored terminal output')
    .option('--debug', 'Print stack traces on internal errors')
    .hook('preAction', (thisCommand) => {
      const opts = thisCommand.opts();
      if (opts.color === false) {
        setNoColor(true);
      }
    });

  program
    .command('scan')
    .description('Statically scan a supported API codebase')
    .argument('[path]', 'Path to backend application root directory', '.')
    .option('--spec <file>', 'Read a local OpenAPI document instead of source code')
    .option('--adapter <name>', 'Select a source adapter explicitly')
    .option('--json', 'Output raw ApiModel JSON')
    .option('--openapi', 'Export OpenAPI 3.0 specification JSON')
    .option('--sarif <file>', 'Output findings as SARIF 2.1.0 JSON')
    .option('--out <file>', 'Write output to file')
    .option('--verbose', 'Show detailed parameter types and provenances')
    .option('--no-baseline', 'Do not filter findings using baseline')
    .option('--baseline <file>', 'Custom baseline file path (default: .mantis/baseline.json)')
    .action(async (targetPath: string, options) => {
      const exitCode = await scanCommand(targetPath, options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  program
    .command('test')
    .description('Execute safe runtime tests against target API')
    .argument('[path]', 'Path to backend application root directory', '.')
    .option('--spec <file>', 'Test operations from a local OpenAPI document')
    .option('--adapter <name>', 'Select a source adapter explicitly')
    .option('--config <file>', 'Path to mantis.config.json')
    .option('--base-url <url>', 'Override target API base URL')
    .option('--dry-run', 'Generate test plan and exit without sending HTTP requests')
    .option('--allow-write', 'Permit write mutation effects')
    .option('--allow-destructive', 'Permit destructive mutation effects (DELETE)')
    .option('--allow-remote', 'Allow testing non-local URLs')
    .option('--yes', 'Confirm destructive executions without prompting')
    .option('--json', 'Output Report JSON')
    .option('--html', 'Output standalone HTML Report')
    .option('--sarif <file>', 'Output findings as SARIF 2.1.0 JSON')
    .option('--out <file>', 'Write output to file')
    .option('--fail-on <severity>', 'Fail exit threshold (error, warning, info)')
    .option('--min-confidence <level>', 'Minimum finding confidence to report (low, medium, high)', 'medium')
    .option('--no-baseline', 'Do not filter findings using baseline')
    .option('--baseline <file>', 'Custom baseline file path (default: .mantis/baseline.json)')
    .option('--pins', 'Replay regression pins from .mantis/pins/ and report regressions')
    .action(async (targetPath: string, options) => {
      const exitCode = await testCommand(targetPath, options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  program
    .command('report')
    .description('Re-render a recorded test session or report without network traffic')
    .argument('[session]', 'Session ID or path to recorded session/report JSON file')
    .option('--json', 'Output Report JSON')
    .option('--html', 'Output standalone HTML Report')
    .option('--out <file>', 'Write output to file')
    .option('--min-confidence <level>', 'Minimum finding confidence to report (low, medium, high)', 'medium')
    .action(async (sessionArg: string | undefined, options) => {
      const exitCode = await reportCommand(sessionArg, options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  program
    .command('diff')
    .description('Compare API changes between two Git refs or two JSON files')
    .argument('[base]', 'Baseline Git ref, branch, SHA, tag, or baseline JSON file')
    .argument('[head]', 'Target Git ref, branch, SHA, tag, or target JSON file (defaults to working tree)')
    .option('--json', 'Output Diff JSON')
    .option('--markdown', 'Output Diff as GitHub-ready Markdown for PR comments')
    .option('--html', 'Output standalone HTML Diff Report (file-based diff)')
    .option('--sarif <file>', 'Output findings as SARIF 2.1.0 JSON')
    .option('--out <file>', 'Write output to designated file path')
    .option('--base-model <file>', 'Path to baseline ApiModel JSON file')
    .option('--root <path>', 'Subfolder path inside repository root (for monorepos)')
    .option(
      '--fail-on <condition>',
      'Fail exit threshold (breaking, security, reliability, error, warning, any)'
    )
    .action(async (base: string | undefined, head: string | undefined, options) => {
      const exitCode = await diffCommand(base, head, options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  program
    .command('init')
    .description('Generate starter mantis.config.json configuration')
    .option('--out <file>', 'Custom configuration output file path')
    .action(async (options) => {
      const exitCode = await initCommand(options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  program
    .command('audit')
    .description('Statically audit API endpoints and middleware authentication chains')
    .argument('[path]', 'Path to backend application root directory', '.')
    .option('--config <file>', 'Path to custom mantis.config.json configuration file')
    .option('--json', 'Output report as machine-readable JSON')
    .option('--markdown', 'Output report as Markdown')
    .option('--out <file>', 'Write audit report to designated file path')
    .option('--fail-on <condition>', 'Fail with exit code 1 if condition is met (e.g. review-first)')
    .action(async (targetPath: string, options) => {
      const exitCode = await auditCommand(targetPath, options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  program
    .command('export')
    .description('Export scanned API map to Postman Collection v2.1, .http, or OpenAPI 3.0 specification')
    .argument('[path]', 'Path to backend application root directory', '.')
    .option('--format <format>', 'Export format (postman, http, openapi)')
    .option('--out <file>', 'Write exported artifact to designated file path')
    .option('--base-url <url>', 'Override target API base URL')
    .option('--title <title>', 'Override collection/specification title')
    .action(async (targetPath: string, options) => {
      const exitCode = await exportCommand(targetPath, options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  program
    .command('check-spec')
    .description('Compare an OpenAPI 3.x specification file against the codebase')
    .argument('<specFile>', 'Path to OpenAPI specification file (JSON or YAML)')
    .argument('[path]', 'Path to backend application root directory', '.')
    .option('--json', 'Output findings as JSON')
    .option('--markdown', 'Output findings as Markdown report')
    .option('--out <file>', 'Write output to designated file path')
    .option('--fail-on <severity>', 'Fail exit threshold (error, warning, info)')
    .option('--baseline <file>', 'Custom baseline file path (default: .mantis/baseline.json)')
    .option('--no-baseline', 'Do not filter findings using baseline')
    .option('--server-base-path <url>', 'Override or specify OpenAPI server base path')
    .action(async (specFile: string, targetPath: string, options) => {
      const exitCode = await checkSpecCommand(specFile, targetPath, options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  const baseline = program
    .command('baseline')
    .description('Manage baselines of accepted legacy findings and diagnostics');

  baseline
    .command('create')
    .description('Record current findings into .mantis/baseline.json')
    .argument('[path]', 'Path to backend application root directory', '.')
    .option('--config <file>', 'Path to mantis.config.json')
    .option('--base-url <url>', 'Override target API base URL')
    .option('--out <file>', 'Custom baseline output path (default: .mantis/baseline.json)')
    .option('--min-confidence <level>', 'Minimum finding confidence to record (low, medium, high)', 'medium')
    .option('--allow-write', 'Permit write mutation effects')
    .option('--allow-destructive', 'Permit destructive mutation effects (DELETE)')
    .option('--allow-remote', 'Allow testing non-local URLs')
    .option('--yes', 'Confirm destructive executions without prompting')
    .action(async (targetPath: string, options) => {
      const exitCode = await baselineCreateCommand(targetPath, options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  baseline
    .command('prune')
    .description('Remove stale entries from .mantis/baseline.json')
    .argument('[path]', 'Path to backend application root directory', '.')
    .option('--config <file>', 'Path to mantis.config.json')
    .option('--base-url <url>', 'Override target API base URL')
    .option('--file <file>', 'Baseline file path (default: .mantis/baseline.json)')
    .option('--min-confidence <level>', 'Minimum finding confidence (low, medium, high)', 'medium')
    .option('--allow-write', 'Permit write mutation effects')
    .option('--allow-destructive', 'Permit destructive mutation effects (DELETE)')
    .option('--allow-remote', 'Allow testing non-local URLs')
    .option('--yes', 'Confirm destructive executions without prompting')
    .action(async (targetPath: string, options) => {
      const exitCode = await baselinePruneCommand(targetPath, options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  program
    .command('pin [targetOrSubcommand] [extraArg]')
    .description('Pin a finding as a permanent regression test, or manage existing pins')
    .option('--session <file>', 'Session or report JSON file containing findings')
    .option('--state <state>', 'Initial pin state (failing or fixed)', 'failing')
    .option('--all', 'Pin all findings in session')
    .option('--json', 'Output as JSON')
    .action(async (targetOrSubcommand: string | undefined, extraArg: string | undefined, options) => {
      const exitCode = await pinCommand(targetOrSubcommand, extraArg, options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  // Primary command: mantis bundle [path]
  program
    .command('bundle [path]')
    .description('Generate sanitized, zero-network debug bundle for issue reports')
    .option('--out <file>', 'Custom output file path (both .json and .md will be created)')
    .option('--anonymize', 'Anonymize route paths and parameter names')
    .option('--finding <id>', 'Include sanitized request/response excerpt for a finding')
    .option('--session <file>', 'Specify recorded session file to read finding from')
    .option('-y, --yes', 'Confirm bundle generation without interactive prompt')
    .action(async (targetPath: string | undefined, options) => {
      const exitCode = await bundleCommand(targetPath, options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  // Secondary/compatibility command group: mantis debug bundle [path]
  const debugCmd = program
    .command('debug')
    .description('Debug utilities and diagnostic bundle generator');

  debugCmd
    .command('bundle [path]')
    .description('Generate sanitized, zero-network debug bundle for issue reports')
    .option('--out <file>', 'Custom output file path (both .json and .md will be created)')
    .option('--anonymize', 'Anonymize route paths and parameter names')
    .option('--finding <id>', 'Include sanitized request/response excerpt for a finding')
    .option('--session <file>', 'Specify recorded session file to read finding from')
    .option('-y, --yes', 'Confirm bundle generation without interactive prompt')
    .action(async (targetPath: string | undefined, options) => {
      const exitCode = await bundleCommand(targetPath, options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  program
    .command('ci-report')
    .description('Internal helper command for GitHub Actions PR reporting')
    .option('--diff <file>', 'Path to ApiModelDiff JSON file')
    .option('--base-model <file>', 'Path to base ApiModel JSON file')
    .option('--head-model <file>', 'Path to head ApiModel JSON file')
    .option('--base-ref <ref>', 'Base Git ref label')
    .option('--head-ref <ref>', 'Head Git ref label')
    .option('--test-report <file>', 'Path to runtime test report JSON file')
    .option('--no-comment', 'Disable PR comment')
    .option('--no-annotations', 'Disable workflow command annotations')
    .option('--annotation-cap <number>', 'Maximum inline annotations to emit (default: 10)', (v) => parseInt(v, 10))
    .option('--root-prefix <path>', 'Prefix prepended to source file paths in annotations')
    .option('--sarif <file>', 'Output filepath for SARIF static analysis export')
    .option('--github-token <token>', 'GitHub API authentication token')
    .option('--repository <owner/repo>', 'GitHub repository name')
    .option('--issue-number <num>', 'Pull request number', (v) => parseInt(v, 10))
    .option('--is-fork', 'Flag indicating head repository is a fork (read-only token)')
    .option('--step-summary <file>', 'Override GITHUB_STEP_SUMMARY output path')
    .action(async (options) => {
      const exitCode = await actionReportCommand(options);
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    });

  const uiAction = async (targetPath: string = '.', uiOptions: { baseUrl?: string; spec?: string; adapter?: string } = {}) => {
    if (uiOptions.spec && uiOptions.adapter) {
      console.error('Error: Choose either --spec or --adapter.');
      process.exitCode = 2;
      return;
    }
    const isTty = Boolean(process.stdin.isTTY && process.stdout.isTTY);
    const isCi = Boolean(process.env.CI && process.env.CI !== '0' && process.env.CI !== 'false');
    if (!isTty || isCi) {
      console.error('Error: mantis ui requires an interactive terminal (TTY).');
      process.exitCode = 2;
      return;
    }
    const resolvedPath = uiOptions.spec ? path.dirname(path.resolve(uiOptions.spec)) : path.resolve(targetPath);
    const adapter = parseAdapterName(uiOptions.adapter);
    const detection = uiOptions.spec || adapter ? { status: 'selected' as const } : await detectProjectFramework(resolvedPath);
    if (detection.status !== 'selected') {
      console.error(detection.status === 'ambiguous' ? MIXED_FRAMEWORK_MESSAGE : NO_FRAMEWORK_MESSAGE);
      program.outputHelp();
      process.exitCode = 2;
      return;
    }
    const { launchTui } = await import('./tui/index.js');
    process.exitCode = await launchTui({ projectPath: resolvedPath, baseUrl: uiOptions.baseUrl, spec: uiOptions.spec, adapter });
  };

  program
    .command('ui')
    .description('Open interactive terminal user interface')
    .argument('[path]', 'Path to backend application root directory', '.')
    .option('--base-url <url>', 'Override target API base URL')
    .option('--spec <file>', 'Explore a local OpenAPI document')
    .option('--adapter <name>', 'Select a source adapter explicitly')
    .action(uiAction);

  program
    .command('open')
    .description('Open interactive terminal user interface (alias of ui)')
    .argument('[path]', 'Path to backend application root directory', '.')
    .option('--base-url <url>', 'Override target API base URL')
    .option('--spec <file>', 'Explore a local OpenAPI document')
    .option('--adapter <name>', 'Select a source adapter explicitly')
    .action(uiAction);

  return program;
}

export async function runCli(argv: string[] = process.argv): Promise<number> {
  if (argv.includes('--no-color')) {
    setNoColor(true);
  }

  const rawArgs = argv.slice(2);
  const commandArgs = rawArgs.filter((arg) => !arg.startsWith('--no-color'));
  const isTty = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const isCi = Boolean(process.env.CI && process.env.CI !== '0' && process.env.CI !== 'false');

  const standaloneBaseUrl = commandArgs.length === 2 && commandArgs[0] === '--base-url' ? commandArgs[1]
    : commandArgs.length === 1 && commandArgs[0]?.startsWith('--base-url=') ? commandArgs[0].slice('--base-url='.length) : undefined;
  if ((commandArgs.length === 0 || standaloneBaseUrl !== undefined) && isTty && !isCi && !argv.includes('--json')) {
    const resolvedPath = path.resolve('.');
    const detection = await detectProjectFramework(resolvedPath);
    if (detection.status !== 'selected') {
      console.error(detection.status === 'ambiguous' ? MIXED_FRAMEWORK_MESSAGE : NO_FRAMEWORK_MESSAGE);
      const program = createCli();
      program.outputHelp();
      return 2;
    }
    const { launchTui } = await import('./tui/index.js');
    return await launchTui({ projectPath: resolvedPath, noColor: argv.includes('--no-color'), baseUrl: standaloneBaseUrl });
  }

  const program = createCli();

  // Exit overrides to prevent commander from calling process.exit directly during tests
  function applyExitOverride(cmd: Command) {
    cmd.exitOverride();
    for (const sub of cmd.commands) {
      applyExitOverride(sub);
    }
  }
  applyExitOverride(program);

  try {
    process.exitCode = undefined;
    await program.parseAsync(argv);
    const code = typeof process.exitCode === 'number' ? process.exitCode : 0;
    process.exitCode = undefined;
    return code;
  } catch (err: unknown) {
    process.exitCode = undefined;
    if (err && typeof err === 'object' && 'exitCode' in err) {
      const code = (err as { exitCode: number }).exitCode;
      if (code === 0) return 0;
      return 2;
    }
    const isDebug = argv.includes('--debug');
    console.error(
      `Internal Error: ${err instanceof Error ? (isDebug ? err.stack : err.message) : String(err)}`,
    );
    return 3;
  }
}
