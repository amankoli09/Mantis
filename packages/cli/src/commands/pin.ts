import path from 'node:path';
import { promises as fs } from 'node:fs';
import {
  type Finding,
  type TestCase,
  type Session,
  type RegressionPin,
  SessionSchema,
  validateReport,
  BUILTIN_ORACLES,
  computeFindingFingerprint,
  createPinFromFinding,
  savePin,
  loadAllPins,
  deletePin,
  pruneFixedPins,
  InputFileTooLargeError,
  InputBoundsError,
  readBoundedFile,
  SESSION_FILE_BYTES,
} from '@mantis/core';

export interface PinCliOptions {
  session?: string;
  json?: boolean;
  state?: 'failing' | 'fixed';
  all?: boolean;
}

async function findLatestSession(sessionsDir: string): Promise<string | null> {
  try {
    const entries = await fs.readdir(sessionsDir, { withFileTypes: true });
    const jsonFiles = entries.filter((e) => e.isFile() && e.name.endsWith('.json'));
    if (jsonFiles.length === 0) return null;

    let latestFile: string | null = null;
    let latestMtime = 0;

    for (const f of jsonFiles) {
      const fullPath = path.join(sessionsDir, f.name);
      const stat = await fs.stat(fullPath);
      if (stat.mtimeMs > latestMtime) {
        latestMtime = stat.mtimeMs;
        latestFile = fullPath;
      }
    }

    return latestFile;
  } catch {
    return null;
  }
}

/**
 * Extracts findings from either a Report JSON or a Session JSON file.
 */
export async function extractFindingsFromSource(filePath: string): Promise<Finding[]> {
  const rawContent = await readBoundedFile(filePath, 'session or report', SESSION_FILE_BYTES);
  const parsed = JSON.parse(rawContent);

  // 1. Report JSON
  const reportValidation = validateReport(parsed);
  if (reportValidation.success && reportValidation.data) {
    return reportValidation.data.findings;
  }

  // 2. Session JSON
  const sessionValidation = SessionSchema.safeParse(parsed);
  if (sessionValidation.success && sessionValidation.data) {
    const session = sessionValidation.data as Session;
    const rawFindings: Finding[] = [];
    for (const exec of session.requests) {
      const fakeTestCase: TestCase = {
        id: `${exec.endpointId}::pin-eval`,
        endpointId: exec.endpointId,
        generatorId: 'session-replay',
        description: `Replay of ${exec.endpointId}`,
        expectedBehavior: 'should-accept',
        request: exec.request,
      };

      const fakeEndpoint = {
        id: exec.endpointId,
        method: exec.request.method,
        path: new URL(exec.request.url).pathname,
        effect: exec.request.effect,
        confidence: 'confirmed' as const,
        auth: { type: 'unknown' as const },
        params: [],
        responses: [],
        middleware: [],
        provenance: { kind: 'literal' as const, filePath: 'session.json', line: 1 },
      };

      for (const oracle of BUILTIN_ORACLES) {
        const result = oracle.judge(fakeTestCase, exec, fakeEndpoint);
        for (const finding of result) {
          if (exec.request.headers && Object.keys(exec.request.headers).length > 0) {
            finding.evidence.request.headers = {
              ...exec.request.headers,
              ...finding.evidence.request.headers,
            };
          }
          rawFindings.push(finding);
        }
      }
    }
    return rawFindings;
  }

  // 3. Raw findings array
  if (Array.isArray((parsed as Record<string, unknown>).findings)) {
    return (parsed as Record<string, unknown>).findings as Finding[];
  }

  return [];
}

/**
 * Handles `mantis pin list`
 */
export async function pinListCommand(projectDir: string = '.', options: PinCliOptions = {}): Promise<number> {
  let pins: RegressionPin[];
  try {
    pins = await loadAllPins(projectDir);
  } catch (error) {
    if (!(error instanceof InputFileTooLargeError || error instanceof InputBoundsError)) throw error;
    console.error(`Error: ${error.message}`);
    return 2;
  }

  if (options.json) {
    console.log(
      JSON.stringify(
        pins.map((p: RegressionPin) => ({
          fingerprint: p.fingerprint,
          endpointId: p.endpointId,
          ruleId: p.expectedBehavior.ruleId,
          description: p.expectedBehavior.description,
          lastKnownState: p.lastKnownState,
          source: p.source,
        })),
        null,
        2,
      ),
    );
    return 0;
  }

  if (pins.length === 0) {
    console.log('No regression pins found in .mantis/pins/.');
    console.log('To pin a finding, run: mantis pin <finding-id>');
    return 0;
  }

  console.log(`\n📌 Committed Regression Pins (${pins.length}):\n`);
  for (const pin of pins) {
    const stateIcon = pin.lastKnownState === 'fixed' ? '🟢 FIXED  ' : '🟡 FAILING';
    console.log(`  ${stateIcon} [${pin.fingerprint}] ${pin.endpointId}`);
    console.log(`     Expected : ${pin.expectedBehavior.description}`);
    console.log(`     File     : .mantis/pins/${pin.fingerprint}.json`);
    console.log(`     Source   : ${pin.source.file}:${pin.source.line}`);
    console.log('');
  }
  return 0;
}

/**
 * Handles `mantis pin prune`
 */
export async function pinPruneCommand(projectDir: string = '.'): Promise<number> {
  const pruned = await pruneFixedPins(projectDir);
  if (pruned.length === 0) {
    console.log('No fixed pins to prune. All active pins are still guarding unresolved issues.');
    return 0;
  }

  console.log(`✓ Pruned ${pruned.length} fixed pin(s):`);
  for (const fp of pruned) {
    console.log(`  - .mantis/pins/${fp}.json`);
  }
  return 0;
}

/**
 * Handles `mantis pin remove <id>`
 */
export async function pinRemoveCommand(id: string, projectDir: string = '.'): Promise<number> {
  const success = await deletePin(projectDir, id);
  if (!success) {
    console.error(`Error: Pin "${id}" not found in .mantis/pins/.`);
    return 2;
  }
  console.log(`✓ Removed pin "${id}".`);
  return 0;
}

/**
 * Main `mantis pin [findingId]` command dispatcher.
 */
export async function pinCommand(
  targetOrSubcommand?: string,
  extraArg?: string,
  options: PinCliOptions = {},
): Promise<number> {
  const projectDir = '.';

  // Subcommands dispatch
  if (targetOrSubcommand === 'list') {
    return pinListCommand(projectDir, options);
  }
  if (targetOrSubcommand === 'prune') {
    return pinPruneCommand(projectDir);
  }
  if (targetOrSubcommand === 'remove' || targetOrSubcommand === 'rm') {
    if (!extraArg) {
      console.error('Error: Please specify the pin fingerprint to remove (e.g., mantis pin remove 3c8f12a9e4b706d1).');
      return 2;
    }
    return pinRemoveCommand(extraArg, projectDir);
  }

  const findingId = targetOrSubcommand;
  if (!findingId && !options.all) {
    // If no argument, default to list
    return pinListCommand(projectDir, options);
  }

  // Find source session or report
  let sourcePath: string | null = null;
  if (options.session) {
    sourcePath = path.resolve(options.session);
  } else {
    const sessionsDir = path.resolve('.mantis/sessions');
    sourcePath = await findLatestSession(sessionsDir);
    if (!sourcePath) {
      // Check for report.json
      const defaultReport = path.resolve('report.json');
      try {
        await fs.access(defaultReport);
        sourcePath = defaultReport;
      } catch {
        // none found
      }
    }
  }

  if (!sourcePath) {
    console.error('Error: No recorded session or report found. Run "mantis test" first to generate findings.');
    return 2;
  }

  let findings: Finding[];
  try {
    findings = await extractFindingsFromSource(sourcePath);
  } catch (err) {
    console.error(`Error reading findings from "${sourcePath}": ${(err as Error).message}`);
    return 2;
  }

  if (findings.length === 0) {
    console.log(`No findings found in "${sourcePath}". Nothing to pin.`);
    return 0;
  }

  // Match target finding(s)
  let matchedFindings: Finding[] = [];
  if (options.all) {
    matchedFindings = findings;
  } else if (findingId) {
    const targetClean = findingId.trim().toLowerCase();
    matchedFindings = findings.filter((f) => {
      const fp = computeFindingFingerprint(f).toLowerCase();
      return (
        fp === targetClean ||
        fp.startsWith(targetClean) ||
        f.endpointId.toLowerCase().includes(targetClean) ||
        f.ruleId.toLowerCase().includes(targetClean)
      );
    });
  }

  if (matchedFindings.length === 0) {
    console.error(`Error: No finding matching "${findingId}" found in "${sourcePath}".`);
    console.log('\nAvailable findings in session:');
    for (const f of findings) {
      const fp = computeFindingFingerprint(f);
      console.log(`  - [${fp}] ${f.endpointId} (${f.ruleId}): ${f.message}`);
    }
    return 2;
  }

  // Save pins
  for (const finding of matchedFindings) {
    const pin = createPinFromFinding(finding, { lastKnownState: options.state ?? 'failing' });
    const savedPath = await savePin(projectDir, pin);
    console.log(`📌 Pinned finding [${pin.fingerprint}] for ${pin.endpointId}`);
    console.log(`   File             : ${savedPath}`);
    console.log(`   Expected Behavior: ${pin.expectedBehavior.description}`);
    console.log(`   Assertion        : ${pin.expectedBehavior.assertion}`);
  }

  console.log(`\n💡 Replay pins in CI with: mantis test --pins --base-url <url>`);
  return 0;
}
