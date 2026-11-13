import path from 'node:path';
import readline from 'node:readline';
import { promises as fs } from 'node:fs';
import {
  type ApiModel,
  type BundleFindingExcerpt,
  type ExecutionResult,
  buildDebugBundle,
  formatBundleMarkdown,
  formatBundleJson,
  redactConfigObject,
} from '@mantis/core';
import { detectExpress, scanProject } from '@mantis/adapter-express';
import { resolveSafeOutputPath, redactExecutionResult } from '@mantis/runner';

// Bodies can echo credentials not identifiable from their field names. Preserve
// their structure while withholding all scalar values in an exported excerpt.
function redactExcerptBody(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactExcerptBody);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactExcerptBody(item)]));
  }
  return '[REDACTED]';
}

export interface BundleCliOptions {
  out?: string;
  anonymize?: boolean;
  finding?: string;
  session?: string;
  json?: boolean;
  markdown?: boolean;
  yes?: boolean;
  rlInterface?: readline.Interface;
}

/**
 * Prompts user interactively for confirmation.
 * Shows the exact, complete Markdown and complete JSON contents before asking for confirmation.
 */
export async function promptBundleConfirmation(
  markdownContent: string,
  jsonContent: string,
  targetJsonFile: string,
  targetMdFile: string,
  rlInterface?: readline.Interface
): Promise<boolean> {
  console.log('\n=================== DEBUG BUNDLE PREVIEW: MARKDOWN ===================');
  console.log(markdownContent);
  console.log('===================== DEBUG BUNDLE PREVIEW: JSON =====================');
  console.log(jsonContent);
  console.log('======================================================================\n');

  const rl = rlInterface ?? readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(
      `Confirm writing debug bundle files to:\n  - ${targetJsonFile}\n  - ${targetMdFile}\n(yes/no): `,
      (answer) => {
        rl.close();
        const trimmed = answer.trim().toLowerCase();
        resolve(trimmed === 'yes' || trimmed === 'y');
      }
    );
  });
}

/**
 * Executes the `mantis bundle [path]` command.
 *
 * Rules:
 * - Collects environment, project metadata, sanitized config, and endpoint summary.
 * - Never includes source code or local absolute directory paths.
 * - Finding excerpts are omitted by default and included only when --finding <id> is provided.
 * - In interactive mode, previews contents and requires explicit confirmation.
 * - In non-interactive mode, requires --yes; exits safely without writing if absent.
 * - Zero network requests and zero telemetry.
 */
export async function bundleCommand(
  targetPath: string = '.',
  options: BundleCliOptions = {}
): Promise<number> {
  const resolvedTarget = path.resolve(targetPath);

  // 1. Verify directory & detect Express
  try {
    const stat = await fs.stat(resolvedTarget);
    if (!stat.isDirectory()) {
      console.error(`Error: Path "${targetPath}" is not a directory.`);
      return 2;
    }
  } catch {
    console.error(`Error: Target directory "${targetPath}" does not exist.`);
    return 2;
  }

  const detection = await detectExpress(resolvedTarget);
  if (!detection.detected) {
    console.error(
      `Error: No Express backend detected at "${targetPath}". Mantis supports Node.js + Express apps.`
    );
    return 2;
  }

  // 2. Scan project statically (0 network calls)
  let model: ApiModel;
  try {
    model = await scanProject(resolvedTarget);
  } catch (err) {
    console.error(`Scan Error: ${(err as Error).message}`);
    return 3;
  }

  // 3. Load config if present (read raw file for debug bundle to capture custom keys)
  let rawConfig: Record<string, unknown> | undefined;
  const configPath = path.join(resolvedTarget, 'mantis.config.json');
  try {
    const configRaw = await fs.readFile(configPath, 'utf-8');
    rawConfig = JSON.parse(configRaw);
  } catch {
    // Config is optional
  }

  // 4. Extract package dependencies
  let projectDependencies: Record<string, string> = {};
  let projectName: string | undefined;
  try {
    const pkgPath = path.join(resolvedTarget, 'package.json');
    const pkgRaw = await fs.readFile(pkgPath, 'utf-8');
    const pkg = JSON.parse(pkgRaw);
    projectName = pkg.name;
    projectDependencies = {
      ...(pkg.dependencies || {}),
      ...(pkg.devDependencies || {}),
    };
  } catch {
    // Ignore if package.json cannot be read
  }

  // 5. Handle opt-in finding excerpt if requested
  let findingExcerpt: BundleFindingExcerpt | undefined;
  if (options.finding) {
    // Look for session or report file
    let sessionData: { requests?: Array<Record<string, unknown>> } | undefined;
    if (options.session) {
      try {
        const sessionRaw = await fs.readFile(path.resolve(options.session), 'utf-8');
        sessionData = JSON.parse(sessionRaw) as { requests?: Array<Record<string, unknown>> };
      } catch (err) {
        console.error(`Error: Could not read session file "${options.session}": ${(err as Error).message}`);
        return 2;
      }
    } else {
      // Check .mantis/sessions/
      const sessionsDir = path.join(resolvedTarget, '.mantis', 'sessions');
      try {
        const files = await fs.readdir(sessionsDir);
        const jsonFiles = files.filter((f) => f.endsWith('.json')).sort();
        if (jsonFiles.length > 0) {
          const latestFile = path.join(sessionsDir, jsonFiles[jsonFiles.length - 1]);
          const sessionRaw = await fs.readFile(latestFile, 'utf-8');
          sessionData = JSON.parse(sessionRaw) as { requests?: Array<Record<string, unknown>> };
        }
      } catch {
        // No sessions found
      }
    }

    if (sessionData && Array.isArray(sessionData.requests)) {
      const match = sessionData.requests.find((r) => r.endpointId === options.finding);
      if (match) {
        // Redact execution result before excerpting
        const authObj = rawConfig?.auth && typeof rawConfig.auth === 'object' ? (rawConfig.auth as Record<string, unknown>) : undefined;
        const secret = typeof authObj?.value === 'string' ? authObj.value : undefined;
        const authHeader = typeof authObj?.header === 'string' ? authObj.header : undefined;
        const redactedMatch = redactExecutionResult(match as unknown as ExecutionResult, secret, authHeader);

        findingExcerpt = {
          ruleId: 'CUSTOM-FINDING',
          severity: 'error',
          message: `Finding for endpoint ${options.finding}`,
          endpointId: options.finding,
          sanitizedRequest: { ...redactedMatch.request, ...(redactedMatch.request.body !== undefined ? { body: redactExcerptBody(redactedMatch.request.body) } : {}) },
          sanitizedResponse: redactedMatch.response ? { ...redactedMatch.response, body: redactExcerptBody(redactedMatch.response.body) } : undefined,
        };
      }
    }

    if (!findingExcerpt) {
      findingExcerpt = {
        ruleId: 'REQUESTED-FINDING',
        severity: 'info',
        message: `Finding excerpt requested for ${options.finding} (no recorded HTTP session found)`,
        endpointId: options.finding,
      };
    }
  }

  // 6. Build Debug Bundle
  const bundle = buildDebugBundle(model, {
    anonymize: options.anonymize,
    rawConfig,
    projectRoot: resolvedTarget,
    projectName,
    projectDependencies,
    findingExcerpt: findingExcerpt ? redactConfigObject(findingExcerpt as unknown as Record<string, unknown>) as unknown as typeof findingExcerpt : undefined,
  });

  const markdownContent = formatBundleMarkdown(bundle);
  const jsonContent = formatBundleJson(bundle);

  // 7. Output paths & resolution
  const defaultDir = path.join(resolvedTarget, '.mantis');
  let targetJsonFile: string;
  let targetMdFile: string;

  if (options.out) {
    try {
      const safePath = resolveSafeOutputPath(options.out, resolvedTarget);
      if (safePath.endsWith('.md')) {
        targetMdFile = safePath;
        targetJsonFile = safePath.replace(/\.md$/, '.json');
      } else if (safePath.endsWith('.json')) {
        targetJsonFile = safePath;
        targetMdFile = safePath.replace(/\.json$/, '.md');
      } else {
        targetJsonFile = `${safePath}.json`;
        targetMdFile = `${safePath}.md`;
      }
    } catch (err) {
      console.error(`Safety Error: ${(err as Error).message}`);
      return 2;
    }
  } else {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    targetJsonFile = path.join(defaultDir, `debug-bundle-${timestamp}.json`);
    targetMdFile = path.join(defaultDir, `debug-bundle-${timestamp}.md`);
  }

  // 8. Refuse to overwrite pre-existing destination files
  const jsonExists = await fs.stat(targetJsonFile).then(() => true).catch(() => false);
  if (jsonExists) {
    console.error(
      `Error: Destination file already exists at "${targetJsonFile}". Refusing to overwrite.`
    );
    return 2;
  }
  const mdExists = await fs.stat(targetMdFile).then(() => true).catch(() => false);
  if (mdExists) {
    console.error(
      `Error: Destination file already exists at "${targetMdFile}". Refusing to overwrite.`
    );
    return 2;
  }

  // 9. Confirmation & Preview Guard
  const isInteractive = process.stdin.isTTY && !options.yes;

  if (isInteractive) {
    const confirmed = await promptBundleConfirmation(
      markdownContent,
      jsonContent,
      targetJsonFile,
      targetMdFile,
      options.rlInterface
    );
    if (!confirmed) {
      console.log('Bundle creation cancelled. No files written.');
      return 0;
    }
  } else if (!options.yes) {
    console.error(
      'Error: Non-interactive environment detected. Pass --yes to confirm writing debug bundle files without interactive prompt.'
    );
    return 2;
  }

  // 10. Write outputs safely using temp files and atomic rename/replacement
  const targetDir = path.dirname(targetJsonFile);
  const nonce = Math.random().toString(36).slice(2, 10);
  const tempJsonFile = path.join(targetDir, `.tmp-${path.basename(targetJsonFile)}-${nonce}`);
  const tempMdFile = path.join(targetDir, `.tmp-${path.basename(targetMdFile)}-${nonce}`);

  let createdTempJson = false;
  let createdTempMd = false;
  let replacedJson = false;

  try {
    await fs.mkdir(targetDir, { recursive: true });

    // Write temp files first
    await fs.writeFile(tempJsonFile, jsonContent, 'utf-8');
    createdTempJson = true;

    await fs.writeFile(tempMdFile, markdownContent, 'utf-8');
    createdTempMd = true;

    // Atomically replace target files
    await fs.rename(tempJsonFile, targetJsonFile);
    replacedJson = true;

    await fs.rename(tempMdFile, targetMdFile);
  } catch (err) {
    console.error(`Error: Failed to write bundle files: ${(err as Error).message}`);

    // Best-effort cleanup: remove temp files or partial target files created in this invocation
    try {
      if (createdTempJson && !replacedJson) {
        await fs.rm(tempJsonFile, { force: true });
      }
      if (createdTempMd) {
        await fs.rm(tempMdFile, { force: true });
      }
      if (replacedJson) {
        // The json was renamed into place, but md failed: remove the newly written json to avoid leaving a partial bundle
        await fs.rm(targetJsonFile, { force: true });
      }
    } catch {
      // Ignore cleanup error
    }

    return 3;
  }

  console.log('✅ Mantis debug bundle generated successfully:');
  console.log(`   JSON:     ${path.relative(process.cwd(), targetJsonFile)}`);
  console.log(`   Markdown: ${path.relative(process.cwd(), targetMdFile)}`);
  console.log('\nYou can now attach or paste these sanitized files into GitHub issues.');

  return 0;
}
