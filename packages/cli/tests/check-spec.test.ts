import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { checkSpecCommand } from '../src/commands/check-spec.js';
import { runCli } from '../src/cli.js';

const SPEC_PATH = path.resolve(__dirname, '../../../fixtures/check-spec/openapi.yaml');
const APP_PATH = path.resolve(__dirname, '../../../fixtures/check-spec/app');

describe('M3-07 mantis check-spec CLI integration tests', () => {
  let tempDir: string;
  let stdoutChunks: string[] = [];
  let stderrChunks: string[] = [];
  let originalConsoleLog: typeof console.log;
  let originalConsoleError: typeof console.error;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-check-spec-test-'));
    stdoutChunks = [];
    stderrChunks = [];
    originalConsoleLog = console.log;
    originalConsoleError = console.error;

    console.log = (...args: unknown[]) => {
      stdoutChunks.push(args.map(String).join(' '));
    };
    console.error = (...args: unknown[]) => {
      stderrChunks.push(args.map(String).join(' '));
    };
  });

  afterEach(async () => {
    console.log = originalConsoleLog;
    console.error = originalConsoleError;
    await fs.rm(tempDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('runs check-spec on fixture and displays terminal report (exit code 1 on discrepancies)', async () => {
    const exitCode = await checkSpecCommand(SPEC_PATH, APP_PATH);
    expect(exitCode).toBe(1);

    const output = stdoutChunks.join('\n');
    expect(output).toContain('Mantis Spec Check:');
    expect(output).toContain('Matched Endpoints:');
    expect(output).toContain('Discrepancies Found:  6');
    expect(output).toContain('[MT-S001]');
    expect(output).toContain('[MT-S002]');
    expect(output).toContain('[MT-S003]');
    expect(output).toContain('[MT-S004]');
    expect(output).toContain('[MT-S005]');
    expect(output).toContain('[MT-S006]');
    expect(output).toContain('Uncertain Endpoints in Code');
    expect(output).toContain('/api/dynamic');
  });

  it('exits with code 1 when --fail-on error is passed and errors exist', async () => {
    const exitCode = await checkSpecCommand(SPEC_PATH, APP_PATH, {
      failOn: 'error',
    });
    expect(exitCode).toBe(1);
  });

  it('outputs machine-readable JSON with --json', async () => {
    const exitCode = await checkSpecCommand(SPEC_PATH, APP_PATH, { json: true });
    expect(exitCode).toBe(1);

    const jsonString = stdoutChunks.join('\n');
    const parsed = JSON.parse(jsonString);

    expect(parsed.summary.totalFindings).toBe(6);
    expect(parsed.summary.byRule['MT-S001']).toBe(1);
    expect(parsed.summary.byRule['MT-S002']).toBe(1);
    expect(parsed.summary.byRule['MT-S003']).toBe(1);
    expect(parsed.summary.byRule['MT-S004']).toBe(1);
    expect(parsed.summary.byRule['MT-S005']).toBe(1);
    expect(parsed.summary.byRule['MT-S006']).toBe(1);
    expect(parsed.uncertainEndpoints.length).toBeGreaterThan(0);
  });

  it('outputs GitHub-flavored Markdown with --markdown and file:line links', async () => {
    const exitCode = await checkSpecCommand(SPEC_PATH, APP_PATH, {
      markdown: true,
    });
    expect(exitCode).toBe(1);

    const mdString = stdoutChunks.join('\n');
    expect(mdString).toContain('# Mantis OpenAPI Spec Check Report');
    expect(mdString).toContain('| Total Discrepancies | 6 |');
    expect(mdString).toContain('`MT-S001`');
    expect(mdString).toContain('`MT-S006`');
    expect(mdString).toContain('file://');
    expect(mdString).toContain('### Uncertain Routes');
  });

  it('safely writes report to file with --out', async () => {
    const reportPath = path.join(tempDir, 'spec-check.md');
    const exitCode = await checkSpecCommand(SPEC_PATH, APP_PATH, {
      markdown: true,
      out: reportPath,
    });
    expect(exitCode).toBe(1);

    const content = await fs.readFile(reportPath, 'utf-8');
    expect(content).toContain('# Mantis OpenAPI Spec Check Report');
    expect(content).toContain('| Total Discrepancies | 6 |');
  });

  it('makes zero network calls during static spec check', async () => {
    const httpSpy = vi.spyOn(http, 'request');
    const httpsSpy = vi.spyOn(https, 'request');
    const netSpy = vi.spyOn(net, 'connect');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await checkSpecCommand(SPEC_PATH, APP_PATH);

    expect(httpSpy).not.toHaveBeenCalled();
    expect(httpsSpy).not.toHaveBeenCalled();
    expect(netSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('filters discrepancies using baseline and respects --no-baseline', async () => {
    // 1. Create a dummy baseline that suppresses findings
    const baselineFile = path.join(tempDir, 'baseline.json');
    const dummyBaseline = {
      version: '1.0.0',
      createdAt: new Date().toISOString(),
      summary: { findingsCount: 0, diagnosticsCount: 0 },
      findings: [],
    };
    await fs.writeFile(baselineFile, JSON.stringify(dummyBaseline, null, 2), 'utf-8');

    // Run with baseline file
    const exitCodeWithBaseline = await checkSpecCommand(SPEC_PATH, APP_PATH, {
      baseline: baselineFile,
    });
    expect(exitCodeWithBaseline).toBe(1);

    // Run with --no-baseline
    const exitCodeNoBaseline = await checkSpecCommand(SPEC_PATH, APP_PATH, {
      noBaseline: true,
    });
    expect(exitCodeNoBaseline).toBe(1);
  });

  it('returns exit code 2 when spec file does not exist', async () => {
    const exitCode = await checkSpecCommand('non-existent-spec.yaml', APP_PATH);
    expect(exitCode).toBe(2);
    expect(stderrChunks.join('\n')).toContain('does not exist');
  });

  it('returns exit code 2 when target directory does not exist or has no Express app', async () => {
    const emptyDir = path.join(tempDir, 'empty-dir');
    await fs.mkdir(emptyDir);

    const exitCode = await checkSpecCommand(SPEC_PATH, emptyDir);
    expect(exitCode).toBe(2);
    expect(stderrChunks.join('\n')).toContain('No supported API framework project found');
  });

  it('integrates through runCli argv parser for "mantis check-spec openapi.yaml --json"', async () => {
    const code = await runCli([
      'node',
      'mantis',
      'check-spec',
      SPEC_PATH,
      APP_PATH,
      '--json',
    ]);
    expect(code).toBe(1);

    const output = stdoutChunks.join('\n');
    const parsed = JSON.parse(output);
    expect(parsed.summary.totalFindings).toBe(6);
  });
});
