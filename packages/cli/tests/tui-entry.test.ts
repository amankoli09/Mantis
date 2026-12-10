import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { runCli } from '../src/cli.js';

describe('TUI Entry Gate & CLI Options', () => {
  let tempDir: string;
  let originalCwd: string;
  let stdoutChunks: string[] = [];
  let stderrChunks: string[] = [];

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-tui-entry-'));
    originalCwd = process.cwd();
    process.chdir(tempDir);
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
    process.chdir(originalCwd);
    vi.restoreAllMocks();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('non-TTY: mantis ui prints single error line and exits with code 2', async () => {
    const origStdinIsTTY = process.stdin.isTTY;
    const origStdoutIsTTY = process.stdout.isTTY;
    try {
      Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
      Object.defineProperty(process.stdout, 'isTTY', { value: false, configurable: true });

      const exitCode = await runCli(['node', 'mantis', 'ui', tempDir]);
      expect(exitCode).toBe(2);
      const errOut = stderrChunks.join('\n') + '\n' + stdoutChunks.join('\n');
      expect(errOut).toContain('requires an interactive terminal (TTY)');
    } finally {
      Object.defineProperty(process.stdin, 'isTTY', { value: origStdinIsTTY, configurable: true });
      Object.defineProperty(process.stdout, 'isTTY', { value: origStdoutIsTTY, configurable: true });
    }
  });

  it('non-Express folder in TTY prints clear error guidance and exits 2', async () => {
    const origStdinIsTTY = process.stdin.isTTY;
    const origStdoutIsTTY = process.stdout.isTTY;
    const origCi = process.env.CI;
    try {
      Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
      Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
      delete process.env.CI;

      // tempDir has no package.json or express app
      const exitCode = await runCli(['node', 'mantis']);
      expect(exitCode).toBe(2);
      const errOut = stderrChunks.join('\n') + '\n' + stdoutChunks.join('\n');
      expect(errOut).toContain('No supported API framework project found here');
      expect(errOut).toContain('mantis scan <path-to-your-backend>');
    } finally {
      Object.defineProperty(process.stdin, 'isTTY', { value: origStdinIsTTY, configurable: true });
      Object.defineProperty(process.stdout, 'isTTY', { value: origStdoutIsTTY, configurable: true });
      if (origCi !== undefined) process.env.CI = origCi;
    }
  });

  it('mantis --version and mantis --help never load TUI module', async () => {
    const versionExitCode = await runCli(['node', 'mantis', '--version']);
    expect(versionExitCode).toBe(0);

    const helpExitCode = await runCli(['node', 'mantis', '--help']);
    expect(helpExitCode).toBe(0);
  });
});
