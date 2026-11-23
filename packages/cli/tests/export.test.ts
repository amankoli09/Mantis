import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import AjvDraft04 from 'ajv-draft-04';
import SwaggerParser from '@apidevtools/swagger-parser';
import { exportCommand, runCli } from '../src/index.js';

describe('CLI mantis export command', () => {
  const nestedRoutersDir = path.resolve(__dirname, '../../../fixtures/nested-routers/app');
  const postmanSchemaPath = path.resolve(__dirname, '../../../fixtures/nested-routers/postman-collection-v2.1.schema.json');
  const schema = JSON.parse(fs.readFileSync(postmanSchemaPath, 'utf8'));
  type AjvConstructor = new (opts?: Record<string, unknown>) => {
    compile: (s: unknown) => (data: unknown) => boolean;
  };
  const AjvClass = ((AjvDraft04 as unknown as { default?: AjvConstructor }).default ??
    AjvDraft04) as unknown as AjvConstructor;
  const ajv = new AjvClass({ strict: false });
  const validatePostmanSchema = ajv.compile(schema);

  let tempDir: string;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mantis-export-test-'));
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
    errorSpy.mockRestore();
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('exports Postman Collection v2.1 to stdout conforming to official schema', async () => {
    const code = await exportCommand(nestedRoutersDir, { format: 'postman' });
    expect(code).toBe(0);

    const loggedOutput = logSpy.mock.calls.map((c) => c[0]).join('\n');
    const parsed = JSON.parse(loggedOutput);

    const isValid = validatePostmanSchema(parsed);
    expect(isValid).toBe(true);
    expect(parsed.info.name).toBe('nested-routers-fixture');
    expect(parsed.item.length).toBeGreaterThan(0);
  });

  it('exports .http file format to stdout with variables and prefix sections', async () => {
    const code = await exportCommand(nestedRoutersDir, { format: 'http' });
    expect(code).toBe(0);

    const loggedOutput = logSpy.mock.calls.map((c) => c[0]).join('\n');
    expect(loggedOutput).toContain('@baseUrl = http://localhost:3000');
    expect(loggedOutput).toContain('@authToken = your-auth-token-here');
    expect(loggedOutput).toContain('### /api/admin');
    expect(loggedOutput).toContain('### /api/products');
    expect(loggedOutput).toContain('### /api/users');
    expect(loggedOutput).toContain('Uncertain Endpoints Summary:');
  });

  it('exports OpenAPI 3.0 specification validating with SwaggerParser', async () => {
    const code = await exportCommand(nestedRoutersDir, { format: 'openapi' });
    expect(code).toBe(0);

    const loggedOutput = logSpy.mock.calls.map((c) => c[0]).join('\n');
    const parsed = JSON.parse(loggedOutput);

    const validated = (await SwaggerParser.validate(
      parsed as unknown as Parameters<typeof SwaggerParser.validate>[0]
    )) as { openapi?: string };
    expect(validated.openapi).toBe('3.0.3');
  });

  it('writes exported artifact to file when --out is specified', async () => {
    const outFile = path.join(tempDir, 'exported.postman.json');
    const code = await exportCommand(nestedRoutersDir, {
      format: 'postman',
      out: outFile,
    });
    expect(code).toBe(0);
    expect(fs.existsSync(outFile)).toBe(true);

    const content = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    expect(validatePostmanSchema(content)).toBe(true);
  });

  it('fails with code 2 when --format is missing', async () => {
    const code = await exportCommand(nestedRoutersDir, {});
    expect(code).toBe(2);
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Missing required option --format')
    );
  });

  it('fails with code 2 when --format is invalid', async () => {
    const code = await exportCommand(nestedRoutersDir, { format: 'yaml' });
    expect(code).toBe(2);
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Invalid export format "yaml"')
    );
  });

  it('fails with code 2 when target path is not an Express app', async () => {
    const notExpressDir = path.resolve(__dirname, '../../../fixtures/not-express');
    const code = await exportCommand(notExpressDir, { format: 'openapi' });
    expect(code).toBe(2);
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('No Express or Fastify project found')
    );
  });

  it('exports Fastify routes and refuses ambiguous mixed-framework projects', async () => {
    fs.writeFileSync(path.join(tempDir, 'package.json'), JSON.stringify({dependencies:{fastify:'*'}}));
    fs.writeFileSync(path.join(tempDir, 'app.js'), "import Fastify from 'fastify'; const app=Fastify(); app.get('/health',async()=>({ok:true}));");
    expect(await exportCommand(tempDir, {format:'openapi'})).toBe(0);
    const document = JSON.parse(logSpy.mock.calls.at(-1)![0] as string);
    expect(document.paths['/health'].get).toBeDefined();
    fs.writeFileSync(path.join(tempDir, 'package.json'), JSON.stringify({dependencies:{fastify:'*',express:'*'}}));
    expect(await exportCommand(tempDir, {format:'openapi'})).toBe(2);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Both Express and Fastify'));
  });

  it('makes zero network calls during export execution', async () => {
    const httpSpy = vi.spyOn(http, 'request');
    const httpsSpy = vi.spyOn(https, 'request');
    const netSpy = vi.spyOn(net, 'connect');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const code = await exportCommand(nestedRoutersDir, { format: 'openapi' });
    expect(code).toBe(0);

    expect(httpSpy).not.toHaveBeenCalled();
    expect(httpsSpy).not.toHaveBeenCalled();
    expect(netSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    httpSpy.mockRestore();
    httpsSpy.mockRestore();
    netSpy.mockRestore();
    fetchSpy.mockRestore();
  });

  it('executes cleanly via runCli argv parsing', async () => {
    const outFile = path.join(tempDir, 'cli-test.http');
    const code = await runCli([
      'node',
      'mantis',
      'export',
      nestedRoutersDir,
      '--format',
      'http',
      '--out',
      outFile,
    ]);
    expect(code).toBe(0);
    expect(fs.existsSync(outFile)).toBe(true);
    const content = fs.readFileSync(outFile, 'utf8');
    expect(content).toContain('@baseUrl = http://localhost:3000');
  });
});
