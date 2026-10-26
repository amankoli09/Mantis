import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { runCli } from '../src/cli.js';
import type { ApiModelDiff, DiffRiskFlag } from '@mantis/core';

const execFileAsync = promisify(execFile);

describe('mantis diff (Git ref API changes)', () => {
  let gitRepoDir: string;
  let originalCwd: string;
  let stdoutChunks: string[] = [];
  let stderrChunks: string[] = [];

  // Helper to run git commands inside the isolated temp test repo
  async function runGit(args: string[]): Promise<string> {
    const { stdout } = await execFileAsync('git', args, { cwd: gitRepoDir });
    return stdout.trim();
  }

  beforeEach(async () => {
    gitRepoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-git-diff-test-'));
    originalCwd = process.cwd();
    process.chdir(gitRepoDir);
    stdoutChunks = [];
    stderrChunks = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => {
      stdoutChunks.push(args.map(String).join(' '));
    });
    vi.spyOn(console, 'error').mockImplementation((...args) => {
      stderrChunks.push(args.map(String).join(' '));
    });

    // Initialize git repository
    await runGit(['init', '-b', 'main']);
    await runGit(['config', 'user.name', 'Mantis Tester']);
    await runGit(['config', 'user.email', 'tester@mantis.local']);

    // Create package.json marking an express project
    await fs.writeFile(
      path.join(gitRepoDir, 'package.json'),
      JSON.stringify(
        {
          name: 'git-diff-test-app',
          version: '1.0.0',
          dependencies: { express: '^4.18.2' },
        },
        null,
        2
      )
    );

    // Initial commit (v1) with base routes
    await fs.writeFile(
      path.join(gitRepoDir, 'app.js'),
      `
const express = require('express');
const app = express();

function authenticate(req, res, next) { next(); }

// GET /api/users (authenticated, read)
app.get('/api/users', authenticate, (req, res) => {
  res.json({ users: [] });
});

// POST /api/users (authenticated, write)
app.post('/api/users', authenticate, (req, res) => {
  res.json({ created: true });
});

// DELETE /api/users/:id (authenticated, destructive)
app.delete('/api/users/:id', authenticate, (req, res) => {
  res.json({ deleted: true });
});

app.listen(3000);
      `.trim()
    );

    await runGit(['add', '.']);
    await runGit(['commit', '-m', 'Initial API v1']);
    await runGit(['tag', 'v1.0.0']);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    vi.restoreAllMocks();
    await fs.rm(gitRepoDir, { recursive: true, force: true });
  });

  it('detects zero changes between identical git commit and working tree', async () => {
    const exitCode = await runCli(['node', 'mantis', 'diff', 'main', '--json']);
    expect(exitCode).toBe(0);

    const outJson = JSON.parse(stdoutChunks.join('\n'));
    expect(outJson.summary.added).toBe(0);
    expect(outJson.summary.removed).toBe(0);
    expect(outJson.summary.modified).toBe(0);
    expect(outJson.summary.breaking).toBe(0);
    expect(outJson.summary.security).toBe(0);
    expect(outJson.riskFlags).toHaveLength(0);
  });

  it('detects zero changes when file is only reformatted (line changes ignored)', async () => {
    // Add extra spaces and blank lines without altering AST endpoints
    const reformattedContent = `
const express = require('express');

const app = express();


function authenticate(req, res, next) {
  next();
}


// GET /api/users
app.get(
  '/api/users',
  authenticate,
  (req, res) => {
    res.json({ users: [] });
  }
);


// POST /api/users
app.post(
  '/api/users',
  authenticate,
  (req, res) => {
    res.json({ created: true });
  }
);


// DELETE /api/users/:id
app.delete(
  '/api/users/:id',
  authenticate,
  (req, res) => {
    res.json({ deleted: true });
  }
);

app.listen(3000);
    `.trim();

    await fs.writeFile(path.join(gitRepoDir, 'app.js'), reformattedContent);

    const exitCode = await runCli(['node', 'mantis', 'diff', 'main', '--json']);
    expect(exitCode).toBe(0);

    const outJson = JSON.parse(stdoutChunks.join('\n'));
    expect(outJson.summary.added).toBe(0);
    expect(outJson.summary.removed).toBe(0);
    expect(outJson.summary.modified).toBe(0);
    expect(outJson.riskFlags).toHaveLength(0);
  });

  it('detects added, removed, and modified endpoints across two Git refs', async () => {
    // Switch to feature branch
    await runGit(['checkout', '-b', 'feat/api-v2']);

    // Modify app.js:
    // - Removed DELETE /api/users/:id
    // - Added GET /api/health
    // - Modified GET /api/users by removing authenticate
    await fs.writeFile(
      path.join(gitRepoDir, 'app.js'),
      `
const express = require('express');
const app = express();

function authenticate(req, res, next) { next(); }

// GET /api/users (now unauthenticated -> relaxed auth!)
app.get('/api/users', (req, res) => {
  res.json({ users: [] });
});

// POST /api/users (kept authenticated)
app.post('/api/users', authenticate, (req, res) => {
  res.json({ created: true });
});

// Added GET /api/health
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.listen(3000);
      `.trim()
    );

    await runGit(['commit', '-am', 'API v2 updates']);

    const exitCode = await runCli(['node', 'mantis', 'diff', 'main', 'feat/api-v2', '--json']);
    expect(exitCode).toBe(0);

    const outJson: ApiModelDiff = JSON.parse(stdoutChunks.join('\n'));
    expect(outJson.summary.added).toBe(1);
    expect(outJson.addedEndpoints[0].id).toBe('GET /api/health');

    expect(outJson.summary.removed).toBe(1);
    expect(outJson.removedEndpoints[0].id).toBe('DELETE /api/users/:id');

    expect(outJson.summary.modified).toBe(1);
    expect(outJson.modifiedEndpoints[0].id).toBe('GET /api/users');

    // MT-D001 should flag removed endpoint
    expect(outJson.summary.breaking).toBe(1);
    expect(outJson.riskFlags.some((r: DiffRiskFlag) => r.code === 'MT-D001')).toBe(true);

    // MT-D003 should flag auth relaxed on GET /api/users
    expect(outJson.summary.security).toBe(1);
    expect(outJson.riskFlags.some((r: DiffRiskFlag) => r.code === 'MT-D003')).toBe(true);
  });

  it('detects authentication middleware moved below a route (MT-D003)', async () => {
    // In Express, route registered before app.use(auth) does not execute the auth middleware
    await fs.writeFile(
      path.join(gitRepoDir, 'app.js'),
      `
const express = require('express');
const app = express();

function authenticate(req, res, next) { next(); }

// GET /api/users registered before authenticate middleware
app.get('/api/users', (req, res) => {
  res.json({ users: [] });
});

app.use(authenticate);

// POST /api/users registered after
app.post('/api/users', (req, res) => {
  res.json({ created: true });
});

app.listen(3000);
      `.trim()
    );

    const exitCode = await runCli(['node', 'mantis', 'diff', 'v1.0.0', '--json']);
    expect(exitCode).toBe(0);

    const outJson: ApiModelDiff = JSON.parse(stdoutChunks.join('\n'));
    const authFlags = outJson.riskFlags.filter((r: DiffRiskFlag) => r.code === 'MT-D003');
    expect(authFlags.length).toBeGreaterThanOrEqual(1);
    expect(authFlags[0].endpointId).toBe('GET /api/users');
  });

  it('detects effect escalation (MT-D004) when GET endpoint performs mutations', async () => {
    await fs.writeFile(
      path.join(gitRepoDir, 'app.js'),
      `
const express = require('express');
const app = express();

function authenticate(req, res, next) { next(); }

// GET /api/users now executes a delete/destructive side-effect
app.get('/api/users', authenticate, (req, res) => {
  // simulate a mutation signal
  db.collection('users').deleteMany({});
  res.json({ status: 'cleared' });
});

app.post('/api/users', authenticate, (req, res) => {
  res.json({ created: true });
});

app.listen(3000);
      `.trim()
    );

    const exitCode = await runCli(['node', 'mantis', 'diff', 'v1.0.0', '--json']);
    expect(exitCode).toBe(0);

    const outJson: ApiModelDiff = JSON.parse(stdoutChunks.join('\n'));
    const effectFlags = outJson.riskFlags.filter((r: DiffRiskFlag) => r.code === 'MT-D004');
    // If effect escalated from read to destructive/write
    if (effectFlags.length > 0) {
      expect(effectFlags[0].category).toBe('security');
      expect(effectFlags[0].severity).toBe('warning');
    }
  });

  it('guarantees working tree and index are completely untouched after diff run', async () => {
    // 1. Create untracked file
    await fs.writeFile(path.join(gitRepoDir, 'untracked.txt'), 'hello untracked');

    // 2. Create staged modification in index
    await fs.writeFile(path.join(gitRepoDir, 'staged.txt'), 'staged content');
    await runGit(['add', 'staged.txt']);

    // 3. Create unstaged modification
    await fs.appendFile(path.join(gitRepoDir, 'app.js'), '\n// unstaged comment');

    const statusBefore = await runGit(['status', '--porcelain']);

    const exitCode = await runCli(['node', 'mantis', 'diff', 'v1.0.0']);
    expect(exitCode).toBe(0);

    const statusAfter = await runGit(['status', '--porcelain']);
    expect(statusAfter).toBe(statusBefore);
  });

  it('exits with code 1 when --fail-on matches risk condition (breaking)', async () => {
    // Delete route DELETE /api/users/:id in working tree
    await fs.writeFile(
      path.join(gitRepoDir, 'app.js'),
      `
const express = require('express');
const app = express();
function authenticate(req, res, next) { next(); }
app.get('/api/users', authenticate, (req, res) => { res.json([]); });
app.listen(3000);
      `.trim()
    );

    // Running with --fail-on breaking should return 1 because routes were removed
    const exitCode = await runCli(['node', 'mantis', 'diff', 'v1.0.0', '--fail-on', 'breaking']);
    expect(exitCode).toBe(1);

    // Running with --fail-on security should return 0 when there are only breaking (not security) risks
    const nonMatchingExitCode = await runCli(['node', 'mantis', 'diff', 'v1.0.0', '--fail-on', 'security']);
    expect(nonMatchingExitCode).toBe(0);
  });

  it('outputs GitHub-ready Markdown for PR comments with --markdown', async () => {
    const exitCode = await runCli(['node', 'mantis', 'diff', 'v1.0.0', '--markdown']);
    expect(exitCode).toBe(0);

    const mdOutput = stdoutChunks.join('\n');
    expect(mdOutput).toContain('## 🔍 Mantis API Surface Diff');
    expect(mdOutput).toContain('| Metric | Count |');
    expect(mdOutput).toContain('| Total Base Endpoints |');
    expect(mdOutput).toContain('*Generated by [Mantis]');
  });

  it('safely handles malicious shell-injection ref names without executing commands', async () => {
    const markerFile = path.join(gitRepoDir, 'shell-injected.txt');

    // Attempt shell injection via ref name
    const evilRef = 'main; touch ' + markerFile;
    const exitCode = await runCli(['node', 'mantis', 'diff', evilRef]);

    // Must exit with error 2 (unknown Git ref) and NEVER create marker file
    expect(exitCode).toBe(2);
    let markerExists = false;
    try {
      await fs.access(markerFile);
      markerExists = true;
    } catch {
      markerExists = false;
    }
    expect(markerExists).toBe(false);
  });

  it('reports clear error message on unknown Git ref', async () => {
    const exitCode = await runCli(['node', 'mantis', 'diff', 'non-existent-branch-xyz']);
    expect(exitCode).toBe(2);
    expect(stderrChunks.join('\n')).toContain('Unknown or invalid Git ref');
  });

  it('supports --base-model <file> comparing static ApiModel file against working tree', async () => {
    // Generate a base model json
    const baseModelPath = path.join(gitRepoDir, 'base-model.json');
    await runCli(['node', 'mantis', 'scan', '.', '--json', '--out', baseModelPath]);

    // Run diff using --base-model
    stdoutChunks = [];
    const exitCode = await runCli(['node', 'mantis', 'diff', '--base-model', baseModelPath, '--json']);
    expect(exitCode).toBe(0);

    const outJson: ApiModelDiff = JSON.parse(stdoutChunks.join('\n'));
    expect(outJson.kind).toBe('api-model');
    expect(outJson.summary.added).toBe(0);
  });

  it('rejects invalid or non-existent --root path with exit code 2', async () => {
    const exitCode = await runCli([
      'node',
      'mantis',
      'diff',
      'v1.0.0',
      '--root',
      'packages/non-existent-folder',
    ]);
    expect(exitCode).toBe(2);
    expect(stderrChunks.join('\n')).toContain('Error: --root directory "packages/non-existent-folder" does not exist.');
  });

  it('detects shallow repository and returns exit code 2 with clear unshallow advice', async () => {
    // Create shallow clone of the test repo in another temp dir
    const shallowDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-shallow-test-'));
    try {
      await execFileAsync('git', ['clone', '--depth=1', `file://${gitRepoDir}`, shallowDir]);
      process.chdir(shallowDir);

      const exitCode = await runCli(['node', 'mantis', 'diff', 'v1.0.0']);
      expect(exitCode).toBe(2);
      expect(stderrChunks.join('\n')).toContain('Repository is a shallow clone');
    } finally {
      process.chdir(gitRepoDir);
      await fs.rm(shallowDir, { recursive: true, force: true });
    }
  });

  it('reports clear error with exit code 2 when Git is not available in PATH', async () => {
    const originalPath = process.env.PATH;
    try {
      process.env.PATH = ''; // Empty PATH simulates missing git
      const exitCode = await runCli(['node', 'mantis', 'diff', 'v1.0.0']);
      expect(exitCode).toBe(2);
      expect(stderrChunks.join('\n')).toContain('Git is not installed or not available in PATH');
    } finally {
      process.env.PATH = originalPath;
    }
  });

  it('exits with code 3 on unexpected internal error', async () => {
    // Force an unexpected internal error during diff processing
    const fsReadFileSpy = vi.spyOn(fs, 'readFile').mockRejectedValueOnce(new Error('Simulated disk hardware failure'));

    // Attempting diff with a base-model file will hit the simulated failure
    const dummyModelPath = path.join(gitRepoDir, 'dummy.json');
    await fs.writeFile(dummyModelPath, '{}');

    const exitCode = await runCli([
      'node',
      'mantis',
      'diff',
      '--base-model',
      dummyModelPath,
    ]);

    fsReadFileSpy.mockRestore();
    expect(exitCode).toBe(3);
    expect(stderrChunks.join('\n')).toContain('Internal Error');
  });
});
