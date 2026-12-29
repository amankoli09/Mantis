/**
 * Stranger Quickstart Integration Test
 *
 * Validates that the README "Quick Start (for your own Express project)" commands
 * work end-to-end. The test:
 *
 *  1. Reads the README and extracts every command from the stranger quick-start
 *     bash block (the one that starts with `npx --no-install mantis`).
 *  2. Maps `npx --no-install mantis <args>` → `node <distBin> <args>` so the built binary
 *     is exercised without requiring a published package.
 *  3. Runs each command in sequence inside a temp directory that:
 *       - lives outside the Mantis repo (no workspace leak)
 *       - contains a minimal Express app + package.json copied from fixtures/simple/app
 *  4. Asserts each command exits 0 and produces expected output.
 *
 * If a README command changes or breaks, this test breaks.
 *
 * NOTE: the `npm install /path/to/mantis-<version>.tgz` line in the README is
 * intentionally skipped here — the test maps `npx --no-install mantis` to the built binary
 * directly so no npm install is needed. The `--dry-run` command also skips
 * `mantis test .` (the live-test command) because no Express server is running.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const cliPackageRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(__dirname, '../../..');
const distBin = path.resolve(cliPackageRoot, 'dist/index.js');
const fixtureAppDir = path.resolve(repoRoot, 'fixtures/simple/app');
const readmePath = path.resolve(repoRoot, 'README.md');

// ---------------------------------------------------------------------------
// README parsing helpers
// ---------------------------------------------------------------------------

/** Section heading that introduces the stranger quick-start block. */
const STRANGER_SECTION_HEADING = '## ⚡ Quick Start (for your own Express project)';

/**
 * Extracts the shell commands from the first ```bash block inside the
 * stranger quick-start section of the README.
 *
 * Returns an array of raw command strings (comment lines excluded).
 * Throws if the section or bash block cannot be found so that a README
 * restructure is immediately visible here.
 */
function extractStrangerCommands(readmeContent: string): string[] {
  const sectionIdx = readmeContent.indexOf(STRANGER_SECTION_HEADING);
  if (sectionIdx === -1) {
    throw new Error(
      `Could not find stranger quick-start section "${STRANGER_SECTION_HEADING}" in README.md. ` +
        'If the heading changed, update STRANGER_SECTION_HEADING in stranger-quickstart.test.ts.',
    );
  }

  // Find the first ```bash block after the section heading
  const afterSection = readmeContent.slice(sectionIdx);
  const bashStart = afterSection.indexOf('```bash\n');
  if (bashStart === -1) {
    throw new Error('Could not find a ```bash block in the stranger quick-start section.');
  }
  const blockContent = afterSection.slice(bashStart + '```bash\n'.length);
  const bashEnd = blockContent.indexOf('```');
  if (bashEnd === -1) {
    throw new Error('The ```bash block in the stranger quick-start section is not closed.');
  }

  return blockContent
    .slice(0, bashEnd)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
}

/**
 * Maps a README command string to an actual executable + args array.
 * - `npm install ...` → skip (we use the built binary directly)
 * - `npx --no-install mantis <args>` → [node, distBin, ...args]
 * Returns null for lines that should be skipped.
 */
function mapCommand(
  cmd: string,
): { executable: string; args: string[]; skipReason?: string } | null {
  if (cmd.startsWith('npm install')) {
    return null; // skip: we map npx --no-install mantis to the built binary instead
  }
  if (cmd.startsWith('npx --no-install mantis ')) {
    const rest = cmd.slice('npx --no-install mantis '.length).trim();
    return { executable: process.execPath, args: [distBin, ...rest.split(/\s+/)] };
  }
  throw new Error(
    `Unexpected command in stranger quick-start section: "${cmd}". ` +
      'Update mapCommand() in stranger-quickstart.test.ts if new command types are added.',
  );
}

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------

let tempDir: string;

beforeAll(() => {
  // Ensure the CLI is built
  if (!fs.existsSync(distBin)) {
    const result = spawnSync('pnpm', ['--filter', '@amankoli09/mantis', 'build'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: 'pipe',
    });
    if (result.status !== 0) {
      throw new Error(`CLI build failed:\n${result.stderr}`);
    }
  }

  // Create a temp directory OUTSIDE the repo (use os.tmpdir() which is not
  // inside the Mantis workspace, so no pnpm hoisting or workspace resolution
  // can interfere).
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mantis-stranger-test-'));

  // Copy the minimal Express app from fixtures/simple/app into the temp dir.
  // The temp dir represents the "stranger's project root".
  for (const file of fs.readdirSync(fixtureAppDir)) {
    fs.copyFileSync(path.join(fixtureAppDir, file), path.join(tempDir, file));
  }
});

afterAll(() => {
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

describe('README stranger quick-start commands', () => {
  // Parse README once and build the command list
  const readmeContent = fs.readFileSync(readmePath, 'utf-8');
  const rawCommands = extractStrangerCommands(readmeContent);

  it('README stranger quick-start section exists and contains npx --no-install mantis commands', () => {
    expect(rawCommands.length).toBeGreaterThan(0);
    const npxCommands = rawCommands.filter((c) => c.startsWith('npx --no-install mantis'));
    expect(npxCommands.length).toBeGreaterThan(0);
  });

  it('mantis init creates mantis.config.json in the stranger temp dir', () => {
    const initCmd = rawCommands.find((c) => c.startsWith('npx --no-install mantis init'));
    expect(initCmd).toBeDefined();
    const mapped = mapCommand(initCmd!);
    expect(mapped).not.toBeNull();

    const result = spawnSync(mapped!.executable, mapped!.args, {
      cwd: tempDir,
      encoding: 'utf8',
      env: { ...process.env, VITEST: undefined },
    });

    expect(result.status).toBe(0);

    const configPath = path.join(tempDir, 'mantis.config.json');
    expect(fs.existsSync(configPath)).toBe(true);

    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as Record<string, unknown>;
    expect(config['$schema']).toContain('packages/runner/config.schema.json');
    expect(config['baseUrl']).toBe('http://127.0.0.1:3000');
  });

  it('mantis scan . discovers endpoints in the stranger temp dir', () => {
    const scanCmd = rawCommands.find((c) => c.startsWith('npx --no-install mantis scan'));
    expect(scanCmd).toBeDefined();
    const mapped = mapCommand(scanCmd!);
    expect(mapped).not.toBeNull();

    const result = spawnSync(mapped!.executable, mapped!.args, {
      cwd: tempDir,
      encoding: 'utf8',
      env: { ...process.env, VITEST: undefined },
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Mantis Scanner');
    // At least one endpoint should be found in the fixture app
    expect(result.stdout).toMatch(/\d+ discovered/);
  });

  it('mantis test . --dry-run produces a test plan without sending HTTP requests', () => {
    const dryRunCmd = rawCommands.find(
      (c) => c.startsWith('npx --no-install mantis test') && c.includes('--dry-run'),
    );
    expect(dryRunCmd).toBeDefined();
    const mapped = mapCommand(dryRunCmd!);
    expect(mapped).not.toBeNull();

    const result = spawnSync(mapped!.executable, mapped!.args, {
      cwd: tempDir,
      encoding: 'utf8',
      env: { ...process.env, VITEST: undefined },
    });

    expect(result.status).toBe(0);
    // Dry-run mode must mention dry run in output
    expect(result.stdout.toLowerCase()).toMatch(/dry.?run/i);
  });
});
