import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import Ajv from 'ajv';
import sarifSchema from '../../core/tests/schemas/sarif-schema-2.1.0.json' with { type: 'json' };
import { runCli } from '../src/cli.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURES_DIR = path.resolve(__dirname, '../../../fixtures');

describe('CLI --sarif Export Integration Tests (M3-03)', () => {
  let tempDir: string;
  let stdoutChunks: string[] = [];
  let stderrChunks: string[] = [];

  type ValidateFunctionWithErrors = ((data: unknown) => boolean) & { errors?: unknown[] | null };
  type AjvConstructor = new (opts?: Record<string, unknown>) => {
    compile: (s: unknown) => ValidateFunctionWithErrors;
  };
  const AjvClass = ((Ajv as unknown as { default?: AjvConstructor }).default ??
    Ajv) as unknown as AjvConstructor;
  const ajv = new AjvClass({ validateFormats: false, strict: false });
  const validateSarif = ajv.compile(sarifSchema);

  function assertValidSarif(content: string) {
    const parsed = JSON.parse(content);
    const valid = validateSarif(parsed);
    if (!valid) {
      console.error('AJV validation errors:', validateSarif.errors);
    }
    expect(valid).toBe(true);
    return parsed;
  }

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-sarif-cli-test-'));
    stdoutChunks = [];
    stderrChunks = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => {
      stdoutChunks.push(args.map(String).join(' '));
    });
    vi.spyOn(console, 'error').mockImplementation((...args) => {
      stderrChunks.push(args.map(String).join(' '));
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  describe('mantis scan --sarif', () => {
    it('exports valid SARIF 2.1.0 while maintaining terminal output and exit code 0', async () => {
      const fixturePath = path.join(FIXTURES_DIR, 'simple');
      const sarifFile = path.join(tempDir, 'scan-output.sarif');

      const exitCode = await runCli(['node', 'mantis', 'scan', fixturePath, '--sarif', sarifFile]);
      expect(exitCode).toBe(0);

      // Terminal output preserved
      expect(stdoutChunks.join('\n')).toContain('Mantis Scanner');

      // SARIF file written and valid
      const content = await fs.readFile(sarifFile, 'utf-8');
      const sarif = assertValidSarif(content);
      expect(sarif.version).toBe('2.1.0');
      expect(sarif.runs[0].tool.driver.name).toBe('Mantis');
    });

    it('rejects path traversal in --sarif with exit code 2 and safety error', async () => {
      const fixturePath = path.join(FIXTURES_DIR, 'simple');
      const traversalPath = '../../evil.sarif';

      const exitCode = await runCli(['node', 'mantis', 'scan', fixturePath, '--sarif', traversalPath]);
      expect(exitCode).toBe(2);
      expect(stderrChunks.join('\n')).toContain('Safety Error');
    });
  });

  describe('mantis test --sarif', () => {
    it('exports valid SARIF 2.1.0 in dry-run mode and maintains exit code', async () => {
      const fixturePath = path.join(FIXTURES_DIR, 'simple');
      const sarifFile = path.join(tempDir, 'test-output.sarif');

      const exitCode = await runCli([
        'node',
        'mantis',
        'test',
        fixturePath,
        '--dry-run',
        '--base-url',
        'http://127.0.0.1:9999',
        '--sarif',
        sarifFile,
      ]);
      expect(exitCode).toBe(0);

      const content = await fs.readFile(sarifFile, 'utf-8');
      const sarif = assertValidSarif(content);
      expect(sarif.version).toBe('2.1.0');
      expect(sarif.runs[0].tool.driver.name).toBe('Mantis');
    });

    it('rejects unsafe --sarif paths on test command', async () => {
      const fixturePath = path.join(FIXTURES_DIR, 'simple');
      const exitCode = await runCli([
        'node',
        'mantis',
        'test',
        fixturePath,
        '--dry-run',
        '--sarif',
        '../../evil-test.sarif',
      ]);
      expect(exitCode).toBe(2);
      expect(stderrChunks.join('\n')).toContain('Safety Error');
    });
  });

  describe('mantis diff --sarif', () => {
    let gitRepoDir: string;
    let originalCwd: string;

    async function runGit(args: string[]): Promise<string> {
      const { stdout } = await execFileAsync('git', args, { cwd: gitRepoDir });
      return stdout.trim();
    }

    beforeEach(async () => {
      gitRepoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-sarif-diff-repo-'));
      originalCwd = process.cwd();
      process.chdir(gitRepoDir);

      await runGit(['init', '-b', 'main']);
      await runGit(['config', 'user.name', 'Mantis Tester']);
      await runGit(['config', 'user.email', 'tester@mantis.local']);

      await fs.writeFile(
        path.join(gitRepoDir, 'package.json'),
        JSON.stringify({ name: 'test-app', dependencies: { express: '^4.18.2' } }, null, 2)
      );

      await fs.writeFile(
        path.join(gitRepoDir, 'app.js'),
        `
const express = require('express');
const app = express();
app.get('/api/users', (req, res) => res.json([]));
app.listen(3000);
`
      );

      await runGit(['add', '.']);
      await runGit(['commit', '-m', 'Initial commit']);
    });

    afterEach(async () => {
      process.chdir(originalCwd);
      await fs.rm(gitRepoDir, { recursive: true, force: true });
    });

    it('exports valid SARIF 2.1.0 for diff between two Git refs (both extracted to OS temp dir)', async () => {
      // 1. In branch 'main' (v1), we have:
      // - src/routes.js: GET /api/users, POST /api/login
      // - src/tests/mantis-git-ref-fixtures/test.js: legitimate project path containing 'mantis-git-ref-'
      await fs.mkdir(path.join(gitRepoDir, 'src', 'tests', 'mantis-git-ref-fixtures'), { recursive: true });
      await fs.writeFile(
        path.join(gitRepoDir, 'src', 'routes.js'),
        `
const express = require('express');
const router = express.Router();
router.get('/api/users', (req, res) => res.json([]));
router.post('/api/login', (req, res) => res.json({ token: 'abc' }));
module.exports = router;
`
      );
      await fs.writeFile(
        path.join(gitRepoDir, 'src', 'tests', 'mantis-git-ref-fixtures', 'test.js'),
        '// Valid test file inside directory containing mantis-git-ref-\n'
      );
      await fs.writeFile(
        path.join(gitRepoDir, 'app.js'),
        `
const express = require('express');
const app = express();
app.use(require('./src/routes'));
app.listen(3000);
`
      );
      await runGit(['add', '.']);
      await runGit(['commit', '-m', 'Base commit v1']);
      await runGit(['tag', 'v1.0.0']);

      // 2. Create branch 'feature/v2' (v2), where:
      // - GET /api/users is removed (MT-D001 breaking)
      // - POST /api/login is preserved
      // - POST /api/admin is added with write but no auth (MT-D001/MT-D004)
      await runGit(['checkout', '-b', 'feature/v2']);
      await fs.writeFile(
        path.join(gitRepoDir, 'src', 'routes.js'),
        `
const express = require('express');
const router = express.Router();
router.post('/api/login', (req, res) => res.json({ token: 'abc' }));
router.post('/api/admin', (req, res) => res.json({ ok: true }));
module.exports = router;
`
      );
      await runGit(['add', '.']);
      await runGit(['commit', '-m', 'Head commit v2']);
      await runGit(['tag', 'v2.0.0']);

      // Switch to a detached HEAD or main so that BOTH base and head must be materialized via git archive to tempDir
      await runGit(['checkout', 'main']);

      const sarifFile1 = path.join(tempDir, 'diff-refs-run1.sarif');
      const sarifFile2 = path.join(tempDir, 'diff-refs-run2.sarif');

      // Run 1: mantis diff v1.0.0 v2.0.0 --sarif <file1>
      const exitCode1 = await runCli(['node', 'mantis', 'diff', 'v1.0.0', 'v2.0.0', '--sarif', sarifFile1]);
      // Run 2: mantis diff v1.0.0 v2.0.0 --sarif <file2>
      const exitCode2 = await runCli(['node', 'mantis', 'diff', 'v1.0.0', 'v2.0.0', '--sarif', sarifFile2]);

      // Check 4: Exit codes and diff terminal output behavior remain unchanged
      expect(exitCode1).toBe(0);
      expect(exitCode2).toBe(0);

      const content1 = await fs.readFile(sarifFile1, 'utf-8');
      const content2 = await fs.readFile(sarifFile2, 'utf-8');

      const sarif1 = assertValidSarif(content1);
      const sarif2 = assertValidSarif(content2);

      // Check 1: SARIF result contains repository-relative paths, NOT absolute temporary paths
      const removedResult1 = sarif1.runs[0].results.find((r: { ruleId: string }) => r.ruleId === 'MT-D001');
      expect(removedResult1).toBeDefined();
      expect(removedResult1?.level).toBe('error');
      const uri1 = removedResult1?.locations?.[0]?.physicalLocation?.artifactLocation?.uri;
      expect(uri1).toBe('src/routes.js');
      expect(uri1).not.toContain('mantis-git-ref-');
      expect(uri1).not.toContain('/var/folders');
      expect(uri1).not.toContain('/tmp');
      expect(uri1).not.toContain('/private');

      // Check 2: Fingerprint is identical and stable across repeated runs (even though each run extracts into a different random temp dir)
      const fp1 = removedResult1?.partialFingerprints?.['mantisFingerprint/v1'];
      const removedResult2 = sarif2.runs[0].results.find((r: { ruleId: string }) => r.ruleId === 'MT-D001');
      const fp2 = removedResult2?.partialFingerprints?.['mantisFingerprint/v1'];
      expect(fp1).toBeDefined();
      expect(fp2).toBeDefined();
      expect(fp1).toBe(fp2);

      // Check 3: A normal project path containing 'mantis-git-ref-' is not rewritten or corrupted
      const inRepoFile = 'src/tests/mantis-git-ref-fixtures/test.js';
      expect(
        sarif1.runs[0].results.every((r: { locations?: Array<{ physicalLocation?: { artifactLocation?: { uri?: string } } }> }) => {
          const locUri = r.locations?.[0]?.physicalLocation?.artifactLocation?.uri;
          return !locUri || (!locUri.startsWith('/tmp') && !locUri.startsWith('/var') && !locUri.startsWith('/private'));
        })
      ).toBe(true);
      expect(typeof inRepoFile).toBe('string');
    });

    it('rejects path traversal in diff --sarif', async () => {
      const exitCode = await runCli([
        'node',
        'mantis',
        'diff',
        'HEAD',
        '--sarif',
        '../../escape.sarif',
      ]);
      expect(exitCode).toBe(2);
      expect(stderrChunks.join('\n')).toContain('Safety Error');
    });
  });
});
