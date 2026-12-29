import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { runCli } from '../src/cli.js';

describe('CLI bundle command (mantis bundle)', () => {
  let tmpDir: string;
  const fixturesDir = path.resolve(__dirname, '../../../fixtures/simple');

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-bundle-test-'));
  });

  afterEach(async () => {
    try {
      await fs.rm(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it('redacts nested credentials and URL tokens in config and selected session excerpts', async () => {
    const app = path.join(tmpDir, 'app');
    await fs.mkdir(app, { recursive: true });
    await fs.writeFile(path.join(app, 'package.json'), JSON.stringify({ name: 'test', dependencies: { express: '^4' } }));
    await fs.writeFile(path.join(app, 'app.js'), "const app = require('express')(); app.get('/x', (req, res) => res.send('ok')); module.exports = app;");
    const secrets = ['bearerSecret123', 'basicSecret456', 'apiSecret789', 'cookieSecret123', 'querySecret456'];
    const config = { auth: { header: 'Authorization', value: `Bearer ${secrets[0]}`, nested: { password: secrets[1], opaque: secrets[2] } }, basic: `Basic ${secrets[1]}`, headers: { 'x-api-key': secrets[2], Cookie: secrets[3] }, baseUrl: `http://localhost:3000/?token=${secrets[4]}`, reference: '${API_TOKEN}' };
    await fs.writeFile(path.join(app, 'mantis.config.json'), JSON.stringify(config));
    const session = path.join(tmpDir, 'session.json');
    await fs.writeFile(session, JSON.stringify({ requests: [{ endpointId: 'GET /x', request: { method: 'GET', url: `http://localhost:3000/?token=${secrets[4]}`, headers: { Authorization: `Bearer ${secrets[0]}`, Cookie: secrets[3], 'x-api-key': secrets[2] } }, response: { status: 200, headers: {}, body: `echo ${secrets.join(' ')}` }, durationMs: 1 }] }));
    const out = path.join(tmpDir, 'redacted');
    expect(await runCli(['node', 'mantis', 'bundle', app, '--out', out, '--yes', '--finding', 'GET /x', '--session', session])).toBe(0);
    for (const content of [await fs.readFile(`${out}.json`, 'utf8'), await fs.readFile(`${out}.md`, 'utf8')]) {
      for (const secret of secrets) expect(content).not.toContain(secret);
      expect(content).toContain('[REDACTED]');
    }
    const parsed = JSON.parse(await fs.readFile(`${out}.json`, 'utf8'));
    expect(parsed.redactedConfig.auth.nested.opaque).toBe('[REDACTED]');
    expect(parsed.redactedConfig.reference).toBe('${API_TOKEN}');
  });

  it('does not copy report contents when a report is supplied as a session', async () => {
    const report = path.join(tmpDir, 'report.json');
    await fs.writeFile(report, JSON.stringify({ findings: [{ message: 'reportSecret987' }] }));
    const out = path.join(tmpDir, 'report-bundle');
    expect(await runCli(['node', 'mantis', 'bundle', fixturesDir, '--out', out, '--yes', '--finding', 'GET /health', '--session', report])).toBe(0);
    for (const suffix of ['json', 'md']) expect(await fs.readFile(`${out}.${suffix}`, 'utf8')).not.toContain('reportSecret987');
  });

  it('guarantees zero network calls during bundle generation', async () => {
    const httpSpy = vi.spyOn(http, 'request');
    const httpsSpy = vi.spyOn(https, 'request');
    const netSpy = vi.spyOn(net, 'connect');

    const outPath = path.join(tmpDir, 'bundle-network-test');
    const exitCode = await runCli([
      'node',
      'mantis',
      'bundle',
      fixturesDir,
      '--out',
      outPath,
      '--yes',
    ]);

    expect(exitCode).toBe(0);
    expect(httpSpy).not.toHaveBeenCalled();
    expect(httpsSpy).not.toHaveBeenCalled();
    expect(netSpy).not.toHaveBeenCalled();

    httpSpy.mockRestore();
    httpsSpy.mockRestore();
    netSpy.mockRestore();
  });

  it('generates both JSON and Markdown bundle files with --yes', async () => {
    const outPath = path.join(tmpDir, 'my-bundle');
    const exitCode = await runCli([
      'node',
      'mantis',
      'bundle',
      fixturesDir,
      '--out',
      outPath,
      '--yes',
    ]);

    expect(exitCode).toBe(0);

    const jsonPath = `${outPath}.json`;
    const mdPath = `${outPath}.md`;

    const jsonExists = await fs.stat(jsonPath).then(() => true).catch(() => false);
    const mdExists = await fs.stat(mdPath).then(() => true).catch(() => false);

    expect(jsonExists).toBe(true);
    expect(mdExists).toBe(true);

    const jsonContent = await fs.readFile(jsonPath, 'utf-8');
    const mdContent = await fs.readFile(mdPath, 'utf-8');

    const parsed = JSON.parse(jsonContent);
    expect(parsed.bundleVersion).toBe('1.0.0');
    expect(parsed.endpoints.length).toBeGreaterThan(0);
    expect(parsed.environment.nodeVersion).toBe(process.version);

    // Markdown checks
    expect(mdContent).toContain('Mantis Debug Bundle');
    expect(mdContent).toContain('Extracted Endpoints (Metadata Only)');
  });

  it('supports mantis debug bundle syntax interchangeably', async () => {
    const outPath = path.join(tmpDir, 'debug-subcommand-test');
    const exitCode = await runCli([
      'node',
      'mantis',
      'debug',
      'bundle',
      fixturesDir,
      '--out',
      outPath,
      '--yes',
    ]);

    expect(exitCode).toBe(0);
    const jsonExists = await fs.stat(`${outPath}.json`).then(() => true).catch(() => false);
    expect(jsonExists).toBe(true);
  });

  it('anonymizes route paths when --anonymize is provided', async () => {
    const outPath = path.join(tmpDir, 'anon-test');
    const exitCode = await runCli([
      'node',
      'mantis',
      'bundle',
      fixturesDir,
      '--out',
      outPath,
      '--anonymize',
      '--yes',
    ]);

    expect(exitCode).toBe(0);

    const jsonContent = await fs.readFile(`${outPath}.json`, 'utf-8');
    const parsed = JSON.parse(jsonContent);

    expect(parsed.anonymized).toBe(true);
    for (const ep of parsed.endpoints) {
      expect(ep.path).toMatch(/^\/seg/);
    }
  });

  it('refuses path traversal in --out option (code 2)', async () => {
    const exitCode = await runCli([
      'node',
      'mantis',
      'bundle',
      fixturesDir,
      '--out',
      '../../escaped-bundle',
      '--yes',
    ]);

    expect(exitCode).toBe(2);
  });

  it('rejects execution and writes nothing when in non-interactive mode without --yes', async () => {
    const outPath = path.join(tmpDir, 'noninteractive-test');
    // Note: Vitest tests run with process.stdin.isTTY = false or undefined
    const exitCode = await runCli([
      'node',
      'mantis',
      'bundle',
      fixturesDir,
      '--out',
      outPath,
    ]);

    expect(exitCode).toBe(2);

    const jsonExists = await fs.stat(`${outPath}.json`).then(() => true).catch(() => false);
    const mdExists = await fs.stat(`${outPath}.md`).then(() => true).catch(() => false);

    expect(jsonExists).toBe(false);
    expect(mdExists).toBe(false);
  });

  it('ensures realistic sensitive fixtures leak zero tokens, passwords, or raw source snippets', async () => {
    // Create a fixture app with synthetic secrets in config and fake endpoints
    const syntheticAppDir = path.join(tmpDir, 'synthetic-app');
    await fs.mkdir(syntheticAppDir, { recursive: true });

    await fs.writeFile(
      path.join(syntheticAppDir, 'package.json'),
      JSON.stringify({
        name: 'synthetic-sensitive-app',
        dependencies: { express: '^4.18.2' },
      }),
      'utf-8'
    );

    await fs.writeFile(
      path.join(syntheticAppDir, 'app.js'),
      `
      const express = require('express');
      const app = express();
      // SOURCE_CODE_MARKER_DO_NOT_LEAK_SECRET_SOURCE_LINE_12345
      app.get('/api/users', (req, res) => {
        const passwordHash = '5f4dcc3b5aa765d61d8327deb882cf99';
        res.json({ users: [] });
      });
      module.exports = app;
      `,
      'utf-8'
    );

    await fs.writeFile(
      path.join(syntheticAppDir, 'mantis.config.json'),
      JSON.stringify({
        baseUrl: 'http://localhost:3000',
        auth: {
          header: 'Authorization',
          value: 'Bearer ghp_VERY_CONFIDENTIAL_PERSONAL_ACCESS_TOKEN_ABC123',
        },
        databasePassword: 'SUPER_SECRET_DB_PASSWORD_XYZ999',
      }),
      'utf-8'
    );

    const outPath = path.join(tmpDir, 'sensitive-bundle-test');
    const exitCode = await runCli([
      'node',
      'mantis',
      'bundle',
      syntheticAppDir,
      '--out',
      outPath,
      '--yes',
    ]);

    expect(exitCode).toBe(0);

    const jsonContent = await fs.readFile(`${outPath}.json`, 'utf-8');
    const mdContent = await fs.readFile(`${outPath}.md`, 'utf-8');

    // Assert zero leaked secrets
    expect(jsonContent).not.toContain('ghp_VERY_CONFIDENTIAL_PERSONAL_ACCESS_TOKEN_ABC123');
    expect(jsonContent).not.toContain('SUPER_SECRET_DB_PASSWORD_XYZ999');
    expect(jsonContent).not.toContain('SOURCE_CODE_MARKER_DO_NOT_LEAK_SECRET_SOURCE_LINE_12345');
    expect(jsonContent).not.toContain('5f4dcc3b5aa765d61d8327deb882cf99');

    expect(mdContent).not.toContain('ghp_VERY_CONFIDENTIAL_PERSONAL_ACCESS_TOKEN_ABC123');
    expect(mdContent).not.toContain('SUPER_SECRET_DB_PASSWORD_XYZ999');
    expect(mdContent).not.toContain('SOURCE_CODE_MARKER_DO_NOT_LEAK_SECRET_SOURCE_LINE_12345');
    expect(mdContent).not.toContain('5f4dcc3b5aa765d61d8327deb882cf99');
  });

  it('renders the complete Markdown and complete JSON contents in interactive preview', async () => {
    const { promptBundleConfirmation } = await import('../src/commands/bundle.js');
    const { PassThrough } = await import('node:stream');
    const { createInterface } = await import('node:readline');
    const input = new PassThrough();
    const rl = createInterface({ input, output: new PassThrough() });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const fullMarkdown = '# Full Markdown Preview\n- item 1\n- item 2';
    const fullJson = JSON.stringify({ key1: 'val1', key2: 'val2', endpoints: [1, 2, 3] }, null, 2);

    // Mock stdin to simulate user cancellation
    const promptPromise = promptBundleConfirmation(
      fullMarkdown,
      fullJson,
      '/path/to/bundle.json',
      '/path/to/bundle.md',
      rl
    );

    // Send 'no' and end stdin
    input.write('no\n');

    const confirmed = await promptPromise;
    expect(confirmed).toBe(false);

    // Verify console.log was called with the COMPLETE markdown and COMPLETE json
    const loggedCalls = consoleSpy.mock.calls.map((c) => c[0]);
    expect(loggedCalls).toContain(fullMarkdown);
    expect(loggedCalls).toContain(fullJson);

    consoleSpy.mockRestore();
  });

  it('cancels confirmation when input closes', async () => {
    const { promptBundleConfirmation } = await import('../src/commands/bundle.js');
    const { PassThrough } = await import('node:stream');
    const { createInterface } = await import('node:readline');
    const input = new PassThrough();
    const rl = createInterface({ input, output: new PassThrough() });
    const confirmation = promptBundleConfirmation('markdown', '{}', 'a.json', 'a.md', rl);
    input.end();
    expect(await confirmation).toBe(false);
  });

  it('writes nothing when interactive user cancels confirmation', async () => {
    const { bundleCommand } = await import('../src/commands/bundle.js');
    const { PassThrough } = await import('node:stream');
    const readline = await import('node:readline');

    // Simulate interactive TTY
    const origIsTTY = process.stdin.isTTY;
    Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });

    const inStream = new PassThrough();
    const outStream = new PassThrough();
    const rl = readline.createInterface({ input: inStream, output: outStream });

    const outPath = path.join(tmpDir, 'cancelled-bundle');

    try {
      const commandPromise = bundleCommand(fixturesDir, {
        out: outPath,
        rlInterface: rl,
      });

      // Respond only after the question is registered, regardless of scan time.
      const question = rl.question.bind(rl);
      rl.question = ((...args: Parameters<typeof rl.question>) => {
        question(...args);
        queueMicrotask(() => inStream.write('no\n'));
      }) as typeof rl.question;

      const exitCode = await commandPromise;
      expect(exitCode).toBe(0);

      // Verify neither file exists
      const jsonExists = await fs.stat(`${outPath}.json`).then(() => true).catch(() => false);
      const mdExists = await fs.stat(`${outPath}.md`).then(() => true).catch(() => false);
      expect(jsonExists).toBe(false);
      expect(mdExists).toBe(false);
    } finally {
      Object.defineProperty(process.stdin, 'isTTY', { value: origIsTTY, configurable: true });
    }
  });

  it('performs atomic cleanup and leaves no partial output files if second write fails', async () => {
    const outPath = path.join(tmpDir, 'failed-write-bundle');
    const targetJsonFile = `${outPath}.json`;
    const targetMdFile = `${outPath}.md`;

    // Spy on fs.rename and simulate failure on the second rename (markdown file)
    const origRename = fs.rename;
    let renameCount = 0;
    const renameSpy = vi.spyOn(fs, 'rename').mockImplementation(async (oldPath, newPath) => {
      renameCount++;
      if (renameCount === 2) {
        throw new Error('SIMULATED_DISK_WRITE_FAILURE');
      }
      return origRename(oldPath, newPath);
    });

    const exitCode = await runCli([
      'node',
      'mantis',
      'bundle',
      fixturesDir,
      '--out',
      outPath,
      '--yes',
    ]);

    expect(exitCode).toBe(3);

    // Assert that the first output file (targetJsonFile) was cleaned up and not left behind
    const jsonExists = await fs.stat(targetJsonFile).then(() => true).catch(() => false);
    const mdExists = await fs.stat(targetMdFile).then(() => true).catch(() => false);

    expect(jsonExists).toBe(false);
    expect(mdExists).toBe(false);

    // Also assert no stray temp files remain in targetDir
    const remainingFiles = await fs.readdir(tmpDir);
    const tempFiles = remainingFiles.filter((f) => f.startsWith('.tmp-'));
    expect(tempFiles).toEqual([]);

    renameSpy.mockRestore();
  });

  it('fails with exit code 2 and refuses to overwrite if destination JSON file already exists', async () => {
    const outPath = path.join(tmpDir, 'existing-json-bundle');
    const existingJsonFile = `${outPath}.json`;
    await fs.writeFile(existingJsonFile, '{"preExisting":true}', 'utf-8');

    const exitCode = await runCli([
      'node',
      'mantis',
      'bundle',
      fixturesDir,
      '--out',
      outPath,
      '--yes',
    ]);

    expect(exitCode).toBe(2);

    // Assert that the pre-existing user file was not modified or deleted
    const content = await fs.readFile(existingJsonFile, 'utf-8');
    expect(content).toBe('{"preExisting":true}');

    // Assert that the .md file was not written
    const mdExists = await fs.stat(`${outPath}.md`).then(() => true).catch(() => false);
    expect(mdExists).toBe(false);
  });

  it('fails with exit code 2 and refuses to overwrite if destination Markdown file already exists', async () => {
    const outPath = path.join(tmpDir, 'existing-md-bundle');
    const existingMdFile = `${outPath}.md`;
    await fs.writeFile(existingMdFile, '# Pre-existing User Document', 'utf-8');

    const exitCode = await runCli([
      'node',
      'mantis',
      'bundle',
      fixturesDir,
      '--out',
      outPath,
      '--yes',
    ]);

    expect(exitCode).toBe(2);

    // Assert that the pre-existing user file was not modified or deleted
    const content = await fs.readFile(existingMdFile, 'utf-8');
    expect(content).toBe('# Pre-existing User Document');

    // Assert that the .json file was not written
    const jsonExists = await fs.stat(`${outPath}.json`).then(() => true).catch(() => false);
    expect(jsonExists).toBe(false);
  });
});
