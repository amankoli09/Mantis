import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { auditCommand } from '../src/commands/audit.js';
import { runCli } from '../src/cli.js';

const FIXTURE_PATH = path.resolve(__dirname, '../../../fixtures/auth-audit/app');

describe('M3-05 mantis audit CLI integration tests', () => {
  let tempDir: string;
  let stdoutChunks: string[] = [];
  let originalConsoleLog: typeof console.log;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-audit-test-'));
    stdoutChunks = [];
    originalConsoleLog = console.log;
    console.log = (...args: unknown[]) => {
      stdoutChunks.push(args.map(String).join(' '));
    };
  });

  afterEach(async () => {
    console.log = originalConsoleLog;
    await fs.rm(tempDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('runs static audit on fixture and displays terminal report (exit code 0)', async () => {
    const exitCode = await auditCommand(FIXTURE_PATH, { noColor: true });
    expect(exitCode).toBe(0);

    const output = stdoutChunks.join('\n');
    expect(output).toContain('Mantis API Auth & Exposure Audit');
    expect(output).toContain('Total endpoints:                       9');
    expect(output).toContain('Endpoints with auth evidence:          4');
    expect(output).toContain('Endpoints with no auth evidence found: 5');
    expect(output).toContain('Review First');
    expect(output).toContain('Intended-Public Endpoints');
    expect(output).toContain('Other Endpoints');
    expect(output).toContain('Endpoints With Auth Evidence');

    // Language assertion
    expect(output.toLowerCase()).not.toContain('has no auth');
    expect(output.toLowerCase()).not.toContain('unprotected');
    expect(output).toContain('no evidence found');
  });

  it('exits with code 1 when --fail-on review-first is passed and mutating endpoints lack auth', async () => {
    const exitCode = await auditCommand(FIXTURE_PATH, {
      failOn: 'review-first',
      noColor: true,
    });

    // Fixture has 2 review-first endpoints (DELETE /api/unsecured/records/:id, POST /api/early-webhook)
    expect(exitCode).toBe(1);
    const output = stdoutChunks.join('\n');
    expect(output).toContain('DELETE /api/unsecured/records/:id');
    expect(output).toContain('POST /api/early-webhook');
  });

  it('outputs machine-readable JSON with --json', async () => {
    const exitCode = await auditCommand(FIXTURE_PATH, { json: true });
    expect(exitCode).toBe(0);

    const jsonString = stdoutChunks.join('\n');
    const parsed = JSON.parse(jsonString);

    expect(parsed.summary.total).toBe(9);
    expect(parsed.summary.withAuthEvidence).toBe(4);
    expect(parsed.summary.reviewFirst).toBe(2);
    expect(parsed.summary.intendedPublic).toBe(2);
    expect(parsed.summary.otherNoEvidence).toBe(1);

    expect(jsonString.toLowerCase()).not.toContain('has no auth');
    expect(jsonString.toLowerCase()).not.toContain('unprotected');
  });

  it('audits Fastify routes without claiming unknown routes are protected', async () => {
    await fs.writeFile(path.join(tempDir, 'package.json'), JSON.stringify({dependencies:{fastify:'*'}}));
    await fs.writeFile(path.join(tempDir, 'app.js'), "import Fastify from 'fastify'; import jwt from '@fastify/jwt'; const app=Fastify(); app.register(jwt,{secret:'fixture'}); app.get('/private',{onRequest:async req=>{await req.jwtVerify();}},async()=>{}); app.get('/unknown',async()=>{});");
    expect(await auditCommand(tempDir, {json:true})).toBe(0);
    const report = JSON.parse(stdoutChunks.join('\n'));
    expect(report.summary.total).toBe(4);
    expect(report.summary.withAuthEvidence).toBe(2);
    expect(report.summary.otherNoEvidence).toBe(2);
  });

  it('outputs GitHub-flavored Markdown with --markdown and file:line links', async () => {
    const exitCode = await auditCommand(FIXTURE_PATH, { markdown: true });
    expect(exitCode).toBe(0);

    const mdString = stdoutChunks.join('\n');
    expect(mdString).toContain('# Mantis API Auth and Exposure Audit Report');
    expect(mdString).toContain('| Total Endpoints | 9 |');
    expect(mdString).toContain('file://');
    expect(mdString).toContain('no evidence found');
    expect(mdString.toLowerCase()).not.toContain('has no auth');
    expect(mdString.toLowerCase()).not.toContain('unprotected');
  });

  it('safely writes audit report to file with --out', async () => {
    const reportPath = path.join(tempDir, 'audit-report.md');
    const exitCode = await auditCommand(FIXTURE_PATH, {
      markdown: true,
      out: reportPath,
    });
    expect(exitCode).toBe(0);

    const content = await fs.readFile(reportPath, 'utf-8');
    expect(content).toContain('# Mantis API Auth and Exposure Audit Report');
    expect(content).toContain('| Total Endpoints | 9 |');
  });

  it('makes zero network calls during static audit (asserted by spies)', async () => {
    const httpSpy = vi.spyOn(http, 'request');
    const httpsSpy = vi.spyOn(https, 'request');
    const netSpy = vi.spyOn(net, 'connect');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const exitCode = await auditCommand(FIXTURE_PATH, { noColor: true });
    expect(exitCode).toBe(0);

    expect(httpSpy).not.toHaveBeenCalled();
    expect(httpsSpy).not.toHaveBeenCalled();
    expect(netSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('integrates through runCli argv parser for "mantis audit --fail-on review-first"', async () => {
    const code = await runCli([
      'node',
      'mantis',
      'audit',
      FIXTURE_PATH,
      '--fail-on',
      'review-first',
      '--no-color',
    ]);
    expect(code).toBe(1);
  });
});
