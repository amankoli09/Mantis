import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runCli } from '../src/cli.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');

// The $schema URL emitted by `mantis init`. If init.ts changes the URL this
// constant must be updated here too — the test below will then enforce the
// file at the new path also exists in the repo.
const EMITTED_SCHEMA_URL =
  'https://raw.githubusercontent.com/amankoli09/Mantis/main/packages/runner/config.schema.json';

// Strip the GitHub raw prefix to get the repo-relative path.
// raw.githubusercontent.com/<owner>/<repo>/<ref>/<path> → <path>
const SCHEMA_REPO_RELATIVE_PATH = EMITTED_SCHEMA_URL.replace(
  /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[^/]+\//,
  '',
);

describe('mantis init', () => {
  let tempDir: string;
  let originalCwd: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-init-test-'));
    originalCwd = process.cwd();
    process.chdir(tempDir);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('generates mantis.config.json with starter configuration', async () => {
    const exitCode = await runCli(['node', 'mantis', 'init']);
    expect(exitCode).toBe(0);

    const configPath = path.join(tempDir, 'mantis.config.json');
    const exists = await fs
      .stat(configPath)
      .then(() => true)
      .catch(() => false);
    expect(exists).toBe(true);

    const content = JSON.parse(await fs.readFile(configPath, 'utf-8'));
    expect(content.baseUrl).toBe('http://127.0.0.1:3000');
    expect(content.allowedEffects).toEqual(['read']);
    expect(content.limits).toBeDefined();
    expect(content.limits.maxRequests).toBe(50);
  });

  it('fails with exit code 2 when config file already exists', async () => {
    // First creation succeeds
    const exitCode1 = await runCli(['node', 'mantis', 'init']);
    expect(exitCode1).toBe(0);

    // Second creation must refuse to overwrite and exit 2
    const exitCode2 = await runCli(['node', 'mantis', 'init']);
    expect(exitCode2).toBe(2);
  });

  it('supports custom output path with --out', async () => {
    const customOut = path.join(tempDir, 'custom-config.json');
    const exitCode = await runCli(['node', 'mantis', 'init', '--out', customOut]);
    expect(exitCode).toBe(0);

    const exists = await fs
      .stat(customOut)
      .then(() => true)
      .catch(() => false);
    expect(exists).toBe(true);
  });
});

describe('mantis init $schema URL integrity', () => {
  it('the $schema URL emitted by init points to a file that exists in the repo', async () => {
    // This test fails immediately if config.schema.json is deleted or moved
    // without updating the URL in init.ts.
    const localSchemaPath = path.join(REPO_ROOT, SCHEMA_REPO_RELATIVE_PATH);
    const exists = await fs
      .stat(localSchemaPath)
      .then(() => true)
      .catch(() => false);
    expect(
      exists,
      `$schema URL "${EMITTED_SCHEMA_URL}" resolves to "${localSchemaPath}" which does not exist in the repo. ` +
        'Run: pnpm --filter @mantis/runner gen:schema',
    ).toBe(true);
  });

  it('the emitted $schema URL path matches packages/runner/config.schema.json', () => {
    // Ensures the URL in init.ts was not accidentally changed to a different schema file.
    expect(SCHEMA_REPO_RELATIVE_PATH).toBe('packages/runner/config.schema.json');
  });

  it('generatedinit config contains the correct $schema URL', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-init-schema-url-'));
    const originalCwd = process.cwd();
    try {
      process.chdir(tempDir);
      await runCli(['node', 'mantis', 'init']);
      const configPath = path.join(tempDir, 'mantis.config.json');
      const content = JSON.parse(await fs.readFile(configPath, 'utf-8')) as Record<string, unknown>;
      expect(content['$schema']).toBe(EMITTED_SCHEMA_URL);
    } finally {
      process.chdir(originalCwd);
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });
});
